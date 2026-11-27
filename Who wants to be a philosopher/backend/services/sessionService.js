const crypto = require("crypto");
const pool = require("../config/db");
const { error } = require("console");

function generateRoomCode() {
    return crypto.randomBytes(3).toString("hex").toUpperCase();
}
async function createSession(hostId, title) {
    const roomCode = generateRoomCode();
    const existingSession = await pool.query(`
        SELECT id FROM game_sessions WHERE room_code = $1`, 
        [roomCode]
    );
    if(existingSession.rows.length > 0) {
        return createSession(hostId, title);
    }
    const result = await pool.query(`
            INSERT INTO game_sessions
            (host_id, title, room_code)
            VALUES ($1, $2, $3)
            RETURNING *
        `,
        [hostId, title, roomCode]
    );
    return result.rows[0]
}
async function joinSession(roomCode, nickname) {
    const sessionResult = await pool.query(`
            SELECT id, status FROM game_sessions
            WHERE room_code = $1
        `,
        [roomCode]
    );
    if(sessionResult.rows.length === 0) {
        throw new Error("Room not found");
    }
    const session = sessionResult.rows[0];
    if(session.status !== 'waiting') {
        throw new Error('This game is not accepting players');
    }
    const existingPlayer = await pool.query(`
            SELECT id FROM session_players
            WHERE session_id = $1
            AND LOWER(nickname) = LOWER($2)
        `,
        [session.id, nickname]
    )
    if(existingPlayer.rows.length > 0) {
        throw new Error("This nickname is already taken")
    }
    const playerResult = await pool.query(`
            INSERT INTO session_players (session_id, nickname)
            VALUES($1, $2)
            RETURNING *
        `,
        [session.id, nickname]
    );
    
    return {
        session,
        player: playerResult.rows[0]
    }
}
async function getSessionPlayers(roomCode) {
    const sessionResult = await pool.query(`
            SELECT id FROM game_sessions
            WHERE room_code = $1
        `,
        [roomCode]
    );
    if(sessionResult.rows.length === 0) {
        throw new Error("Room not found");
    }
    const playersResult = await pool.query(`
            SELECT id, nickname, total_score, is_connected, joined_at
            FROM session_players
            WHERE session_id = $1
            ORDER BY joined_at ASC
        `,
        [sessionResult.rows[0].id]
    );
    return playersResult.rows;
}
async function startSession(roomCode, hostId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const result = await client.query(`
            SELECT id, status
            FROM game_sessions
            WHERE room_code = $1
            AND host_id = $2
            FOR UPDATE
        `, [roomCode, hostId]);

        if (result.rows.length === 0) {
            throw new Error("Session not found or unauthorized");
        }

        const session = result.rows[0];

        if (session.status !== "waiting") {
            throw new Error("Session has already started or finished");
        }

        await validateSessionQuestions(session.id, client);

        const updatedSession = await client.query(`
            UPDATE game_sessions
            SET status = 'active'
            WHERE id = $1
            RETURNING *
        `, [session.id]);

        if (updatedSession.rows.length === 0) {
            throw new Error("Session could not be started");
        }

        await client.query("COMMIT");

        return updatedSession.rows[0];

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
async function addQuestionToSession(sessionId, questionId, hostId, points = 1) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
    
    
        const questionResult = await client.query(`
                SELECT q.id, q.content_text
                FROM questions q
                JOIN question_sets qs
                ON q.question_set_id = qs.id
                WHERE q.id = $1
                AND qs.user_id = $2
            `, 
            [questionId, hostId]
        );
        if(questionResult.rows.length === 0) {
            throw new Error("Question not found or unathorized");
        }
        const optionsResult = await client.query(`
                SELECT option_text, is_correct, display_order
                FROM answer_options
                WHERE question_id = $1
                ORDER BY display_order ASC
            `,
            [questionId]
        );
        if(optionsResult.rows.length < 2) {
            throw new Error("Question must have at least two options");
        }

        const missingMediaResult = await client.query(`
            SELECT file_name
            FROM question_expected_media
            WHERE question_id = $1
            AND uploaded_media_id IS NULL
        `, [questionId]);

        if (missingMediaResult.rows.length > 0) {
            throw new Error("Some required media files have not been uploaded");
        }

        const mediaResult = await client.query(`
                SELECT
                    ma.file_name,
                    ma.file_path,
                    ma.media_type,
                    qm.display_order
                FROM question_media qm
                JOIN media_assets ma ON ma.id = qm.media_id
                WHERE qm.question_id = $1
                ORDER BY qm.display_order ASC
            `,
            [questionId]
        )
        
        const correctOptions = optionsResult.rows.filter(
            option => option.is_correct === true
        );
        if(correctOptions.length !== 1) {
            throw new Error("Question must have exactly one correct answer");
        }

        const sessionResult = await client.query(`
                SELECT id, status
                FROM game_sessions
                WHERE id = $1
                AND host_id = $2
                FOR UPDATE
            `,
            [sessionId, hostId]
        );
        if(sessionResult.rows.length === 0) {
            throw new Error("Session not found or unauthorized");
        }
        if(sessionResult.rows[0].status !== 'waiting') {
            throw new Error("Cannot add questions after the game has started");
        }
        const orderResult = await client.query(`
                SELECT COALESCE(MAX(display_order), 0) + 1 AS next_order
                FROM session_questions
                WHERE session_id = $1
            `,
            [sessionId]
        );
        const displayOrder = orderResult.rows[0].next_order
        const sessionQuestionResult = await client.query(`
                INSERT INTO session_questions (
                    session_id,
                    original_question_id,
                    content_text,
                    display_order,
                    points
                )
                VALUES ($1, $2, $3, $4, $5)
                RETURNING id
            `,
            [
                sessionId,
                questionId,
                questionResult.rows[0].content_text,
                displayOrder,
                points
            ]
        );

        const sessionQuestionId = sessionQuestionResult.rows[0].id;
        for(const option of optionsResult.rows) {
            await client.query(`
                    INSERT INTO session_answer_options (
                        session_question_id,
                        option_text,
                        is_correct,
                        display_order
                    )
                    VALUES ($1, $2, $3, $4)
                `,
                [
                    sessionQuestionId,
                    option.option_text,
                    option.is_correct,
                    option.display_order
                ]
            );
        }

        for(const media of mediaResult.rows) {
            await client.query(`
                    INSERT INTO session_question_media (
                        session_question_id,
                        file_name,
                        file_path,
                        media_type,
                        display_order
                    )
                    VALUES ($1, $2, $3, $4, $5)
                `,
                [
                    sessionQuestionId,
                    media.file_name,
                    media.file_path,
                    media.media_type,
                    media.display_order
                ]
            )
        }

        await client.query("COMMIT");
        return {
            sessionQuestionId,
            contentText: questionResult.rows[0].content_text,
            media: mediaResult.rows.map(item => ({
                file_name: item.file_name,
                media_type: item.media_type,
                display_order: item.display_order
            })),
            displayOrder,
            points,
            options: optionsResult.rows.map(option => ({
                option_text: option.option_text,
                display_order: option.display_order
            }))
        };
    } catch (error) {
        await client.query("ROLLBACK");
        if(error.code === '23505') {
            throw new Error("This question has already been added to this session");
        }
        throw error;
    } finally {
        client.release();
    }
}
async function getSessionQuestions(sessionId) {
    const result = await pool.query(`
            SELECT
                sq.id,
                sq.content_text,
                sq.display_order,
                sq.points,
                sao.id AS option_id,
                sao.option_text,
                sao.display_order AS option_order,
                sqm.file_name AS media_file_name,
                sqm.file_path AS media_file_path,
                sqm.media_type,
                sqm.display_order AS media_order
            FROM session_questions sq
            LEFT JOIN session_answer_options sao
            ON sao.session_question_id = sq.id
            LEFT JOIN session_question_media sqm
            ON sqm.session_question_id = sq.id
            WHERE sq.session_id = $1
            ORDER BY 
                sq.display_order ASC,
                sao.display_order ASC,
                sqm.display_order ASC
        `,
        [sessionId]
    );
    const questions = [];
    for(const row of result.rows) {
        let question = questions.find(q => q.id === row.id);
        if(!question) {
            question = {
                id: row.id,
                content_text: row.content_text,
                display_order: row.display_order,
                points: Number(row.points),
                options: [],
                media: []
            }
            questions.push(question)
        }
        if(row.option_id) {
            question.options.push({
                id: row.option_id,
                option_text: row.option_text,
                display_order: row.option_order
            });
        }
        if(row.media_file_name && !question.media.some(media => media.file_path === row.media_file_path)) {
            question.media.push({
                file_name: row.media_file_name,
                file_path: row.media_file_path,
                media_type: row.media_type,
                display_order: row.media_order
            });
        }
    }
    return questions;
}
async function getCurrentQuestion(attemptId) {
    const attemptResult = await pool.query(`
            SELECT 
                id,
                session_id,
                current_question_order,
                status
            FROM player_attempts
            WHERE id = $1
        `, 
        [attemptId]
    );
    if(attemptResult.rows.length === 0) {
        throw new Error("Attempt not found")
    }
    const attempt = attemptResult.rows[0];
    if(attempt.status !== "active") {
        throw new Error("Attempt is not active")
    }
    const questionResult = await pool.query(`
            SELECT id
            FROM session_questions
            WHERE session_id = $1
            AND display_order = $2
        `, 
        [
            attempt.session_id,
            attempt.current_question_order
        ]
    );
    if(questionResult.rows.length === 0) {
        throw new Error("Question not found");
    }

    const questionId = questionResult.rows[0].id;
    const questionData = await pool.query(`
            SELECT
                sq.id,
                sq.content_text,
                sq.display_order,
                sq.points,
                sao.id AS option_id,
                sao.option_text,
                sao.display_order AS option_order
            FROM session_questions sq
            LEFT JOIN session_answer_options sao
            ON sao.session_question_id = sq.id
            WHERE sq.id = $1
            ORDER BY sao.display_order ASC
        `, 
        [questionId]
    );
    const firstRow = questionData.rows[0];
    const question = {
        id: firstRow.id,
        content_text: firstRow.content_text,
        display_order: firstRow.display_order,
        points: Number(firstRow.points),
        options: questionData.rows
                .filter(row => row.option_id)
                .map(row => ({
                    id: row.option_id,
                    option_text: row.option_text,
                    display_order: row.option_order
                }))
    };
    const mediaResult = await pool.query(`
        SELECT
            file_name,
            file_path,
            media_type,
            display_order
        FROM session_question_media
        WHERE session_question_id = $1
        ORDER BY display_order ASC
    `, [question.id]);

    question.media = mediaResult.rows;
    return question;
}
async function submitAnswer(attemptId, selectedOptionId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const attemptResult = await client.query(`
            SELECT
                id,
                session_id,
                player_id,
                current_question_order,
                status
            FROM player_attempts
            WHERE id = $1
            FOR UPDATE
        `, [attemptId]);

        if (attemptResult.rows.length === 0) {
            throw new Error("Attempt not found");
        }

        const attempt = attemptResult.rows[0];

        if (attempt.status !== "active") {
            throw new Error("Attempt is not active");
        }

        const questionResult = await client.query(`
            SELECT id, points
            FROM session_questions
            WHERE session_id = $1
            AND display_order = $2
        `, [
            attempt.session_id,
            attempt.current_question_order
        ]);

        if (questionResult.rows.length === 0) {
            throw new Error("Current question not found");
        }

        const question = questionResult.rows[0];

        const optionResult = await client.query(`
            SELECT id, is_correct
            FROM session_answer_options
            WHERE id = $1
            AND session_question_id = $2
        `, [selectedOptionId, question.id]);

        if (optionResult.rows.length === 0) {
            throw new Error("Invalid answer option");
        }

        const isCorrect = optionResult.rows[0].is_correct;

        const pointsEarned = isCorrect
            ? Number(question.points)
            : 0;

        await client.query(`
            INSERT INTO answers (
                attempt_id,
                session_question_id,
                selected_option_id,
                is_correct,
                points_earned
            )
            VALUES ($1, $2, $3, $4, $5)
        `, [
            attemptId,
            question.id,
            selectedOptionId,
            isCorrect,
            pointsEarned
        ]);

        let hasNext = false;
        if (!isCorrect) {
            await client.query(`
                UPDATE player_attempts
                SET
                    status = 'finished',
                    end_reason = 'wrong_answer',
                    ended_at = CURRENT_TIMESTAMP
                WHERE id = $1
            `, [attemptId]);

        } else {
            const nextQuestionResult = await client.query(`
                SELECT EXISTS (
                    SELECT 1
                    FROM session_questions
                    WHERE session_id = $1
                    AND display_order > $2
                ) AS has_next
            `, [
                attempt.session_id,
                attempt.current_question_order
            ]);

            hasNext = nextQuestionResult.rows[0].has_next;

            await client.query(`
                UPDATE player_attempts
                SET
                    total_score = total_score + $1,
                    current_question_order = current_question_order + 1,
                    status = $2,
                    end_reason = $3,
                    ended_at = $4
                WHERE id = $5
            `, [
                pointsEarned,
                hasNext ? 'active' : 'finished',
                hasNext ? null : 'completed',
                hasNext ? null : new Date(),
                attemptId
            ]);
        }


        await client.query("COMMIT");

        return {
            isCorrect,
            pointsEarned,
            attemptFinished: !isCorrect || !hasNext,
            endReason: !isCorrect
                ? "wrong_answer"
                : !hasNext
                    ? "completed"
                    : null
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
async function startAttempt(sessionId, playerId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");
        const sessionResult = await client.query(`
            SELECT id, status
            FROM game_sessions
            WHERE id = $1
            FOR UPDATE
        `, [sessionId]);

        if (sessionResult.rows.length === 0) {
            throw new Error("Session not found");
        }

        if (sessionResult.rows[0].status !== "active") {
            throw new Error("Session is not active");
        }

        const activeAttemptResult = await client.query(`
            SELECT id
            FROM player_attempts
            WHERE session_id = $1
            AND status = 'active'
            LIMIT 1
        `, [sessionId]);

        if (activeAttemptResult.rows.length > 0) {
            throw new Error("Another player's attempt is already active");
        }

        const playerResult = await client.query(`
            SELECT id
            FROM session_players
            WHERE id = $1
            AND session_id = $2
        `, [playerId, sessionId]);

        if (playerResult.rows.length === 0) {
            throw new Error("Player not found in this session");
        }
        const activeAttempt = await client.query(`
            SELECT id
            FROM player_attempts
            WHERE session_id = $1
            AND player_id = $2
            AND status = 'active'
        `, [sessionId, playerId]);

        if (activeAttempt.rows.length > 0) {
            throw new Error("Player already has an active attempt");
        }
        const attemptNumberResult = await client.query(`
            SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_number
            FROM player_attempts
            WHERE session_id = $1
            AND player_id = $2
        `, [sessionId, playerId]);

        const attemptNumber = attemptNumberResult.rows[0].next_number;

        const result = await client.query(`
            INSERT INTO player_attempts (
                session_id,
                player_id,
                attempt_number
            )
            VALUES ($1, $2, $3)
            RETURNING id
        `, [sessionId, playerId, attemptNumber]);
        await client.query("COMMIT");

        return {
            attemptId: result.rows[0].id,
            attemptNumber
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
async function endAttempt(attemptId, reason) {
    const result = await pool.query(`
        UPDATE player_attempts
        SET
            status = 'finished',
            end_reason = $1,
            ended_at = CURRENT_TIMESTAMP
        WHERE id = $2
        AND status = 'active'
        RETURNING id
    `, [reason, attemptId]);

    if (result.rows.length === 0) {
        throw new Error("Active attempt not found");
    }

    return {
        success: true,
        reason
    };
}
async function getAttemptStatus(attemptId) {
    const result = await pool.query(`
        SELECT
            id,
            player_id,
            status,
            current_question_order,
            total_score,
            attempt_number,
            end_reason,
            started_at,
            ended_at
        FROM player_attempts
        WHERE id = $1
    `, [attemptId]);

    if (result.rows.length === 0) {
        throw new Error("Attempt not found");
    }

    return result.rows[0];
}
async function getLeaderboard(sessionId) {
    const result = await pool.query(`
        SELECT
            sp.id AS player_id,
            sp.nickname,
            COALESCE(SUM(pa.total_score), 0) AS total_score,
            COUNT(pa.id) AS attempts_count
        FROM session_players sp
        LEFT JOIN player_attempts pa
            ON pa.player_id = sp.id
            AND pa.session_id = sp.session_id
        WHERE sp.session_id = $1
        GROUP BY sp.id, sp.nickname
        ORDER BY total_score DESC
    `, [sessionId]);

    return result.rows;
}
async function getSessionResults(sessionId) {
    const result = await pool.query(`
        SELECT
            sp.nickname,
            pa.attempt_number,
            pa.total_score,
            pa.status,
            pa.end_reason,
            pa.started_at,
            pa.ended_at
        FROM player_attempts pa
        JOIN session_players sp
            ON sp.id = pa.player_id
        WHERE pa.session_id = $1
        ORDER BY pa.started_at DESC
    `, [sessionId]);

    return result.rows;
}
async function getPlayerAnswers(attemptId) {
    const result = await pool.query(`
        SELECT
            sq.content_text,
            ao.option_text AS selected_answer,
            a.is_correct,
            a.points_earned,
            a.answered_at
        FROM answers a
        JOIN session_questions sq
            ON sq.id = a.session_question_id
        LEFT JOIN session_answer_options ao
            ON ao.id = a.selected_option_id
        WHERE a.attempt_id = $1
        ORDER BY sq.display_order ASC
    `, [attemptId]);

    return result.rows;
}
async function finishSession(sessionId, hostId) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const sessionResult = await client.query(`
            UPDATE game_sessions
            SET status = 'finished'
            WHERE id = $1
            AND host_id = $2
            AND status = 'active'
            RETURNING id
        `, [sessionId, hostId]);

        if (sessionResult.rows.length === 0) {
            throw new Error("Session not found or already finished");
        }

        await client.query(`
            UPDATE player_attempts
            SET status = 'finished',
                end_reason = 'completed',
                ended_at = CURRENT_TIMESTAMP
            WHERE session_id = $1
            AND status = 'active'
        `, [sessionId]);

        await client.query("COMMIT");

        return { success: true };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
async function validateSessionQuestions(sessionId, client = pool) {
    const result = await client.query(`
        SELECT
            sq.id,

            COUNT(DISTINCT sao.id) AS option_count,

            COUNT(DISTINCT CASE
                WHEN sao.is_correct = TRUE THEN sao.id
            END) AS correct_count,

            COUNT(DISTINCT CASE
                WHEN qem.id IS NOT NULL
                AND qem.uploaded_media_id IS NULL
                THEN qem.id
            END) AS missing_media_count

        FROM session_questions sq

        LEFT JOIN session_answer_options sao
            ON sao.session_question_id = sq.id

        LEFT JOIN question_expected_media qem
            ON qem.question_id = sq.original_question_id

        WHERE sq.session_id = $1

        GROUP BY sq.id
    `, [sessionId]);

    if (result.rows.length === 0) {
        throw new Error("Session must contain at least one question");
    }

    for (const question of result.rows) {

        if (Number(question.option_count) < 2) {
            throw new Error("Every question must have at least two options");
        }

        if (Number(question.correct_count) !== 1) {
            throw new Error("Every question must have exactly one correct answer");
        }

        if (Number(question.missing_media_count) > 0) {
            throw new Error("Some required media files have not been uploaded");
        }
    }

    return true;
}
async function useLifeline(attemptId, playerId, lifelineType) {
    const client = await pool.connect();

    const enabledColumns = {
        fifty_fifty: "enable_fifty_fifty",
        ask_audience: "enable_ask_audience",
        phone_a_friend: "enable_phone_a_friend",
        ask_host: "enable_ask_host"
    };

    try {
        await client.query("BEGIN");

        if (!enabledColumns[lifelineType]) {
            throw new Error("Invalid lifeline");
        }

        const attemptResult = await client.query(`
            SELECT id, session_id, current_question_order
            FROM player_attempts
            WHERE id = $1
            AND player_id = $2
            AND status = 'active'
            FOR UPDATE
        `, [attemptId, playerId]);

        if (attemptResult.rows.length === 0) {
            throw new Error("Active attempt not found");
        }

        const attempt = attemptResult.rows[0];

        const sessionResult = await client.query(`
            SELECT ${enabledColumns[lifelineType]} AS enabled
            FROM game_sessions
            WHERE id = $1
        `, [attempt.session_id]);

        if (!sessionResult.rows[0]?.enabled) {
            throw new Error("This lifeline is disabled");
        }

        const usedResult = await client.query(`
            INSERT INTO attempt_lifelines (attempt_id, lifeline_type)
            VALUES ($1, $2)
            ON CONFLICT DO NOTHING
            RETURNING lifeline_type
        `, [attemptId, lifelineType]);

        if (usedResult.rows.length === 0) {
            throw new Error("Lifeline already used");
        }

        let result = {};

        if (lifelineType === "fifty_fifty") {
            const questionResult = await client.query(`
                SELECT id
                FROM session_questions
                WHERE session_id = $1
                AND display_order = $2
            `, [attempt.session_id, attempt.current_question_order]);

            const questionId = questionResult.rows[0]?.id;

            const wrongOptions = await client.query(`
                SELECT id
                FROM session_answer_options
                WHERE session_question_id = $1
                AND is_correct = FALSE
                ORDER BY RANDOM()
                LIMIT 2
            `, [questionId]);

            result.removedOptionIds = wrongOptions.rows.map(row => row.id);
        }


        if (lifelineType === "ask_audience" || lifelineType === "phone_a_friend") {
            const qr = await client.query(`
                SELECT id FROM session_questions
                WHERE session_id = $1 AND display_order = $2
            `, [attempt.session_id, attempt.current_question_order]);
            const opts = (await client.query(`
                SELECT id, is_correct FROM session_answer_options
                WHERE session_question_id = $1
            `, [qr.rows[0]?.id])).rows;
            const correct = opts.find(o => o.is_correct);
            const wrong = opts.filter(o => !o.is_correct);
            if (lifelineType === "ask_audience") {
                let left = 100 - (45 + Math.floor(Math.random() * 36));
                const poll = {};
                poll[correct.id] = 100 - left;
                wrong.forEach((o, i) => {
                    const share = i === wrong.length - 1 ? left : Math.floor(Math.random() * (left + 1));
                    poll[o.id] = share; left -= share;
                });
                result.audience = poll;
            } else {
                const right = Math.random() < 0.75;
                const pick = right ? correct : wrong[Math.floor(Math.random() * wrong.length)];
                result.friendOptionId = pick.id;
                result.friendConfidence = right ? 70 + Math.floor(Math.random() * 25) : 40 + Math.floor(Math.random() * 20);
            }
        }

        await client.query("COMMIT");

        return {
            success: true,
            lifelineType,
            ...result
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
module.exports = {
    generateRoomCode,
    validateSessionQuestions,
    createSession,
    joinSession,
    getSessionPlayers,
    startSession,
    addQuestionToSession,
    getSessionQuestions,
    getCurrentQuestion,
    submitAnswer,
    startAttempt,
    endAttempt,
    getAttemptStatus,
    getLeaderboard,
    getSessionResults,
    getPlayerAnswers,
    finishSession,
    useLifeline
};