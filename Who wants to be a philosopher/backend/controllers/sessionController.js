const sessionService = require("../services/sessionService");
const pool = require("../config/db");

async function createSession(req, res) {
    try {
        const { title, questionSetId, gameMode, timeLimit } = req.body;
        const hostId = req.userId;

        if (!title || !title.trim()) {
            return res.status(400).json({ message: "Session title is required" });
        }

        let questionIds = [];
        if (questionSetId) {
            const q = await pool.query(`
                SELECT q.id FROM questions q
                JOIN question_sets qs ON qs.id = q.question_set_id
                WHERE qs.id = $1 AND qs.user_id = $2
                ORDER BY q.ctid
            `, [questionSetId, hostId]);
            questionIds = q.rows.map(r => r.id);
            if (!questionIds.length) {
                return res.status(400).json({ message: "This question set has no questions yet" });
            }
        }

        const session = await sessionService.createSession(hostId, title.trim());

        for (const qid of questionIds) {
            await sessionService.addQuestionToSession(session.id, qid, hostId, 1);
        }

        const mode = ["queue", "random", "host"].includes(gameMode) ? gameMode : null;
        const secs = Number.isInteger(timeLimit) && timeLimit >= 5 && timeLimit <= 300 ? timeLimit : null;
        if (mode || secs) {
            await pool.query(`
                UPDATE game_sessions
                SET player_selection_mode = COALESCE($1, player_selection_mode),
                    question_time_limit = COALESCE($2, question_time_limit)
                WHERE id = $3
            `, [mode, secs, session.id]).catch(e => console.error("Session settings:", e.message));
        }

        return res.status(201).json({
            message: "Session created successfully",
            session,
            questionCount: questionIds.length
        });
    } catch (error) {
        console.error("CREATE SESSION ERROR:", error);
        return res.status(500).json({ message: error.message || "Failed to create session" });
    }
}

module.exports = { createSession };
