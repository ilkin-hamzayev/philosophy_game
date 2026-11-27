const sessionService = require("../services/sessionService");
const pool = require("../config/db");
const jwt = require("jsonwebtoken");

const activeTimers = new Map();

function registerSocketHandlers(io) {
    function startQuestionTimer(attemptId, playerId, roomCode, playerSocket, timeLimit) {
        const oldTimer = activeTimers.get(attemptId);

        if (oldTimer) clearTimeout(oldTimer);
        io.to(roomCode).emit("question-timer", { timeLimit });

        const timer = setTimeout(async () => {
            try {
                await sessionService.endAttempt(attemptId, "timeout");

                playerSocket.data.activeAttemptId = null;

                io.to(roomCode).emit("attempt-ended", {
                    playerId,
                    endReason: "timeout"
                });

                await startNextPlayer(
                    playerSocket.data.sessionId,
                    roomCode
                );

            } catch (error) {
                console.error("Timer error:", error.message);
            } finally {
                activeTimers.delete(attemptId);
            }
        }, timeLimit * 1000);

        activeTimers.set(attemptId, timer);
    }
    async function startNextPlayer(sessionId, roomCode) {
        const sessionResult = await pool.query(`
            SELECT player_selection_mode, question_time_limit
            FROM game_sessions
            WHERE id = $1
            AND status = 'active'
        `, [sessionId]);

        if (sessionResult.rows.length === 0) return;

        const session = sessionResult.rows[0];

        // Host rejimində növbəti şagirdi müəllim seçir.
        if (session.player_selection_mode === "host") {
            io.to(roomCode).emit("waiting-for-teacher-selection");
            return;
        }

        const playersResult = await pool.query(`
            SELECT sp.id, sp.nickname, sp.socket_id
            FROM session_players sp
            WHERE sp.session_id = $1
            AND sp.is_connected = TRUE
            AND sp.socket_id IS NOT NULL
            AND NOT EXISTS (
                SELECT 1
                FROM player_attempts pa
                WHERE pa.session_id = sp.session_id
                AND pa.player_id = sp.id
            )
            ORDER BY sp.joined_at ASC
        `, [sessionId]);

        const players = playersResult.rows;

        if (players.length === 0) {
            io.to(roomCode).emit("all-players-finished");
            return;
        }

        let player;

        if (session.player_selection_mode === "random") {
            player = players[Math.floor(Math.random() * players.length)];
        } else {
            player = players[0];
        }

        const playerSocket = io.sockets.sockets.get(player.socket_id);

        if (!playerSocket) {
            await pool.query(`
                UPDATE session_players
                SET is_connected = FALSE, socket_id = NULL
                WHERE id = $1 AND socket_id = $2
            `, [player.id, player.socket_id]);

            return startNextPlayer(sessionId, roomCode);
        }

        const attempt = await sessionService.startAttempt(
            sessionId,
            player.id
        );

        playerSocket.data.sessionId = sessionId;
        playerSocket.data.roomCode = roomCode;
        playerSocket.data.activeAttemptId = attempt.attemptId;
        playerSocket.data.questionTimeLimit = session.question_time_limit;

        const question = await sessionService.getCurrentQuestion(
            attempt.attemptId
        );

        startQuestionTimer(
            attempt.attemptId,
            player.id,
            roomCode,
            playerSocket,
            session.question_time_limit
        );

        io.to(roomCode).emit("player-selected", {
            playerId: player.id,
            nickname: player.nickname
        });

        io.to(roomCode).emit("question-started", {
            attemptId: attempt.attemptId,
            activePlayerId: player.id,
            question
        });
    }
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token;

        if (!token) {
            socket.data.role = "student";
            return next();
        }

        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            socket.data.userId = decoded.userId;
            socket.data.role = "teacher";

            next();
        } catch (error) {
            next(new Error("Invalid or expired token"));
        }
    });
    io.on("connection", (socket) => {
        console.log("User connected:", socket.id);
        
        // Host opens the waiting room: joins the socket room so player-joined events arrive before the game starts.
        socket.on("host-join-room", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can host a room");
                }
                const roomCode = data && data.roomCode;
                const r = await pool.query(
                    `SELECT id FROM game_sessions WHERE room_code = $1 AND host_id = $2`,
                    [roomCode, socket.data.userId]
                );
                if (r.rows.length === 0) throw new Error("Session not found or unauthorized");
                socket.join(roomCode);
                socket.data.sessionId = r.rows[0].id;
                socket.data.roomCode = roomCode;
                callback?.({ success: true });
            } catch (error) {
                callback?.({ success: false, message: error.message });
            }
        });

        socket.on("start-game", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can start games");
                }

                const { roomCode } = data;

                if (!roomCode) {
                    throw new Error("Room code is required");
                }

                const waiting = await pool.query(`
                    SELECT COUNT(*)::int AS n
                    FROM session_players sp
                    JOIN game_sessions gs ON gs.id = sp.session_id
                    WHERE gs.room_code = $1
                    AND gs.host_id = $2
                    AND sp.is_connected = TRUE
                    AND sp.socket_id IS NOT NULL
                `, [roomCode, socket.data.userId]);

                if (waiting.rows[0].n === 0) {
                    throw new Error("No players have joined yet. Share the room code and wait for at least one player.");
                }

                const session = await sessionService.startSession(
                    roomCode,
                    socket.data.userId
                );

                socket.join(roomCode);

                socket.data.sessionId = session.id;
                socket.data.roomCode = roomCode;

                io.to(roomCode).emit("game-started", {
                    sessionId: session.id,
                    status: session.status,
                    gameMode: session.game_mode
                });

                // Hələlik yalnız classroom rejimini işə salırıq.
                if (session.game_mode !== "classroom") {
                    callback?.({
                        success: true,
                        message: "Game started",
                        gameMode: session.game_mode
                    });
                    return;
                }

                const playersResult = await pool.query(`
                    SELECT id, nickname, socket_id, is_connected, joined_at
                    FROM session_players
                    WHERE session_id = $1
                    AND is_connected = TRUE
                    AND socket_id IS NOT NULL
                    ORDER BY joined_at ASC
                `, [session.id]);

                const players = playersResult.rows;

                if (players.length === 0) {
                    throw new Error("No connected players");
                }

                // Müəllim özü seçir.
                if (session.player_selection_mode === "host") {
                    callback?.({
                        success: true,
                        selectionMode: "host",
                        players: players.map(({ id, nickname, joined_at }) => ({
                            id,
                            nickname,
                            joined_at
                        }))
                    });
                    return;
                }

                // Təsadüfi seçim.
                let selectedPlayer;

                if (session.player_selection_mode === "random") {
                    selectedPlayer = players[
                        Math.floor(Math.random() * players.length)
                    ];
                }

                // Növbə ilə seçim.
                else if (session.player_selection_mode === "queue") {
                    selectedPlayer = players[0];
                }

                else {
                    throw new Error("Invalid player selection mode");
                }

                const playerSocket = io.sockets.sockets.get(
                    selectedPlayer.socket_id
                );

                if (!playerSocket) {
                    throw new Error("Selected player disconnected");
                }

                const attempt = await sessionService.startAttempt(
                    session.id,
                    selectedPlayer.id
                );

                playerSocket.data.sessionId = session.id;
                playerSocket.data.roomCode = roomCode;
                playerSocket.data.activeAttemptId = attempt.attemptId;
                playerSocket.data.questionTimeLimit = session.question_time_limit;
                

                const question = await sessionService.getCurrentQuestion(
                    attempt.attemptId
                );

                startQuestionTimer(
                    attempt.attemptId,
                    selectedPlayer.id,
                    roomCode,
                    playerSocket,
                    session.question_time_limit
                );

                io.to(roomCode).emit("player-selected", {
                    playerId: selectedPlayer.id,
                    nickname: selectedPlayer.nickname
                });

                io.to(roomCode).emit("question-started", {
                    attemptId: attempt.attemptId,
                    activePlayerId: selectedPlayer.id,
                    question
                });

                callback?.({
                    success: true,
                    selectionMode: session.player_selection_mode,
                    selectedPlayer: {
                        id: selectedPlayer.id,
                        nickname: selectedPlayer.nickname
                    }
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("get-players", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can view players");
                }

                const { roomCode } = socket.data;

                const sessionResult = await pool.query(`
                    SELECT id
                    FROM game_sessions
                    WHERE room_code = $1
                    AND host_id = $2
                `, [roomCode, socket.data.userId]);

                if (sessionResult.rows.length === 0) {
                    throw new Error("Unauthorized session");
                }

                const players = await sessionService.getSessionPlayers(roomCode);

                callback?.({
                    success: true,
                    players
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("select-player", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can select players");
                }

                const { playerId } = data;
                const { roomCode } = socket.data;

                const sessionResult = await pool.query(`
                    SELECT id, question_time_limit
                    FROM game_sessions
                    WHERE room_code = $1
                    AND host_id = $2
                    AND status = 'active'
                    AND game_mode = 'classroom'
                    AND player_selection_mode = 'host'
                `, [roomCode, socket.data.userId]);

                if (sessionResult.rows.length === 0) {
                    throw new Error("Invalid session or selection mode");
                }

                const session = sessionResult.rows[0];

                const activeAttempt = await pool.query(`
                    SELECT id
                    FROM player_attempts
                    WHERE session_id = $1
                    AND status = 'active'
                    LIMIT 1
                `, [session.id]);

                if (activeAttempt.rows.length > 0) {
                    throw new Error("Another player's attempt is active");
                }

                const playerResult = await pool.query(`
                    SELECT id, nickname, socket_id, is_connected
                    FROM session_players
                    WHERE id = $1
                    AND session_id = $2
                `, [playerId, session.id]);

                if (playerResult.rows.length === 0) {
                    throw new Error("Player not found");
                }

                const player = playerResult.rows[0];

                if (!player.is_connected || !player.socket_id) {
                    throw new Error("Player is not connected");
                }

                const playerSocket = io.sockets.sockets.get(player.socket_id);

                if (!playerSocket) {
                    throw new Error("Player disconnected");
                }

                const attempt = await sessionService.startAttempt(
                    session.id,
                    playerId
                );

                playerSocket.data.sessionId = session.id;
                playerSocket.data.roomCode = roomCode;
                playerSocket.data.activeAttemptId = attempt.attemptId;
                playerSocket.data.questionTimeLimit = session.question_time_limit;

                const question = await sessionService.getCurrentQuestion(
                    attempt.attemptId
                );

                startQuestionTimer(
                    attempt.attemptId,
                    playerId,
                    roomCode,
                    playerSocket,
                    session.question_time_limit
                );

                io.to(roomCode).emit("player-selected", {
                    playerId,
                    nickname: player.nickname
                });

                io.to(roomCode).emit("question-started", {
                    attemptId: attempt.attemptId,
                    activePlayerId: playerId,
                    question
                });

                callback?.({
                    success: true,
                    attempt
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("join-room", async (data, callback) => {
            try {
                if (socket.data.role !== "student") {
                    throw new Error("Teachers cannot join as students");
                }
                const { roomCode, nickname } = data;

                if (!roomCode || !nickname?.trim()) {
                    throw new Error("Room code and nickname are required");
                }

                const result = await sessionService.joinSession(
                    roomCode,
                    nickname.trim()
                );

                const { session, player } = result;

                await pool.query(
                    `UPDATE session_players
                     SET socket_id = $1, is_connected = TRUE
                     WHERE id = $2`,
                    [socket.id, player.id]
                );

                socket.join(roomCode);

                socket.data.sessionId = session.id;
                socket.data.playerId = player.id;
                socket.data.roomCode = roomCode;

                socket.to(roomCode).emit("player-joined", {
                    playerId: player.id,
                    nickname: player.nickname
                });

                callback?.({
                    success: true,
                    player,
                    session
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("use-lifeline", async (data, callback) => {
            try {
                if (socket.data.role !== "student") {
                    throw new Error("Only students can use lifelines");
                }

                const attemptId = socket.data.activeAttemptId;
                const { lifelineType } = data;

                if (!attemptId) {
                    throw new Error("You are not the active player");
                }

                const result = await sessionService.useLifeline(
                    attemptId,
                    socket.data.playerId,
                    lifelineType
                );

                // Otaqdakı hamı istifadə olunan köməyi görür.
                io.to(socket.data.roomCode).emit("lifeline-used", {
                    playerId: socket.data.playerId,
                    ...result
                });

                callback?.({
                    success: true,
                    result
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("submit-answer", async (data, callback) => {
            try {
                if (socket.data.role !== "student") {
                    throw new Error("Only students can submit answers");
                }

                const attemptId = socket.data.activeAttemptId;
                const { selectedOptionId } = data;

                if (!attemptId) {
                    throw new Error("You are not the active player");
                }

                if (!selectedOptionId) {
                    throw new Error("Answer is required");
                }

                const attemptStatus = await sessionService.getAttemptStatus(attemptId);

                if (
                    !attemptStatus ||
                    attemptStatus.player_id !== socket.data.playerId ||
                    attemptStatus.status !== "active"
                ) {
                    throw new Error("Invalid or inactive attempt");
                }

                const result = await sessionService.submitAnswer(
                    attemptId,
                    selectedOptionId
                );

                const timer = activeTimers.get(attemptId);

                if (timer) {
                    clearTimeout(timer);
                    activeTimers.delete(attemptId);
                }

                io.to(socket.data.roomCode).emit("answer-result", {
                    playerId: socket.data.playerId,
                    ...result
                });

                const leaderboard = await sessionService.getLeaderboard(
                    socket.data.sessionId
                );

                io.to(socket.data.roomCode).emit("leaderboard-updated", {
                    leaderboard
                });

                if (result.attemptFinished) {
                    socket.data.activeAttemptId = null;

                    io.to(socket.data.roomCode).emit("attempt-ended", {
                        playerId: socket.data.playerId,
                        endReason: result.endReason
                    });

                    await startNextPlayer(
                        socket.data.sessionId,
                        socket.data.roomCode
                    );
                } else {
                    const nextQuestion = await sessionService.getCurrentQuestion(
                        attemptId
                    );
                    startQuestionTimer(
                        attemptId,
                        socket.data.playerId,
                        socket.data.roomCode,
                        socket,
                        socket.data.questionTimeLimit
                    );
                    io.to(socket.data.roomCode).emit("question-started", {
                        attemptId,
                        activePlayerId: socket.data.playerId,
                        question: nextQuestion
                    });
                }

                callback?.({
                    success: true,
                    result
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("get-leaderboard", async (data, callback) => {
            try {
                const sessionId = socket.data.sessionId;

                if (!sessionId) {
                    throw new Error("You are not in a game session");
                }

                const leaderboard = await sessionService.getLeaderboard(sessionId);

                callback?.({
                    success: true,
                    leaderboard
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("get-session-results", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can view session results");
                }

                const sessionId = socket.data.sessionId;

                if (!sessionId) {
                    throw new Error("No active session");
                }

                const results = await sessionService.getSessionResults(sessionId);

                callback?.({
                    success: true,
                    results
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });
        socket.on("disconnect", async () => {
            console.log("User disconnected:", socket.id);

            if (!socket.data.playerId) return;

            try {
                await pool.query(`
                    UPDATE session_players
                    SET is_connected = FALSE, socket_id = NULL
                    WHERE id = $1 AND socket_id = $2
                `, [socket.data.playerId, socket.id]);

                const attemptId = socket.data.activeAttemptId;

                if (attemptId) {
                    const timer = activeTimers.get(attemptId);

                    if (timer) {
                        clearTimeout(timer);
                        activeTimers.delete(attemptId);
                    }

                    await sessionService.endAttempt(attemptId, "disconnected");

                    socket.data.activeAttemptId = null;

                    io.to(socket.data.roomCode).emit("attempt-ended", {
                        playerId: socket.data.playerId,
                        endReason: "disconnected"
                    });

                    await startNextPlayer(
                        socket.data.sessionId,
                        socket.data.roomCode
                    );
                }
            } catch (error) {
                console.error("Disconnect error:", error.message);
            }
        });
        socket.on("finish-game", async (data, callback) => {
            try {
                if (socket.data.role !== "teacher") {
                    throw new Error("Only teachers can finish games");
                }

                const { sessionId, roomCode } = socket.data;

                if (!sessionId || !roomCode) {
                    throw new Error("No active session");
                }

                await sessionService.finishSession(
                    sessionId,
                    socket.data.userId
                );

                // Həmin sessiyanın bütün aktiv timer-lərini təmizlə.
                const attemptsResult = await pool.query(`
                    SELECT id
                    FROM player_attempts
                    WHERE session_id = $1
                `, [sessionId]);

                for (const attempt of attemptsResult.rows) {
                    const timer = activeTimers.get(attempt.id);

                    if (timer) {
                        clearTimeout(timer);
                        activeTimers.delete(attempt.id);
                    }
                }

                // Otaqdakı bütün iştirakçılara bildir.
                io.to(roomCode).emit("game-finished", {
                    sessionId
                });

                callback?.({
                    success: true,
                    message: "Game finished"
                });

            } catch (error) {
                callback?.({
                    success: false,
                    message: error.message
                });
            }
        });

    });
}

module.exports = registerSocketHandlers;
