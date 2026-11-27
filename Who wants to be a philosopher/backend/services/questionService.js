const pool = require("../config/db");

async function createQuestion(userId, questionSetId, contentText, options) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const setResult = await client.query(`
            SELECT id FROM question_sets
            WHERE id = $1 AND user_id = $2
        `, [questionSetId, userId]);

        if (setResult.rows.length === 0) {
            throw new Error("Question set not found");
        }

        if (!contentText || !contentText.trim()) {
            throw new Error("Question cannot be empty");
        }

        if (
            !Array.isArray(options) ||
            options.length < 2 ||
            options.some(option =>
                !option.option_text || !option.option_text.trim()
            ) ||
            options.filter(option => option.is_correct === true).length !== 1
        ) {
            throw new Error(
                "Provide at least two non-empty options and exactly one correct answer"
            );
        }
        const questionResult = await client.query(`
            INSERT INTO questions (question_set_id, content_text)
            VALUES ($1, $2)
            RETURNING *
        `, [questionSetId, contentText || null]);

        const question = questionResult.rows[0];

        for (let i = 0; i < options.length; i++) {
            await client.query(`
                INSERT INTO answer_options (
                    question_id, option_text, is_correct, display_order
                )
                VALUES ($1, $2, $3, $4)
            `, [
                question.id,
                options[i].option_text,
                options[i].is_correct,
                i + 1
            ]);
        }

        await client.query("COMMIT");
        return question;

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}


async function getQuestions(userId, questionSetId) {
    const questionsResult = await pool.query(`
        SELECT
            q.id,
            q.content_text,
            q.created_at,
            ao.id AS option_id,
            ao.option_text,
            ao.display_order,
            ao.is_correct
        FROM questions q
        JOIN question_sets qs ON qs.id = q.question_set_id
        LEFT JOIN answer_options ao ON ao.question_id = q.id
        WHERE qs.user_id = $1
        AND qs.id = $2
        ORDER BY q.created_at, ao.display_order
    `, [userId, questionSetId]);

    const mediaResult = await pool.query(`
        SELECT
            qm.question_id,
            ma.id AS media_id,
            ma.file_name,
            ma.file_path,
            ma.media_type,
            qm.display_order
        FROM question_media qm
        JOIN media_assets ma ON ma.id = qm.media_id
        JOIN questions q ON q.id = qm.question_id
        JOIN question_sets qs ON qs.id = q.question_set_id
        WHERE qs.user_id = $1
        AND qs.id = $2
        ORDER BY qm.display_order
    `, [userId, questionSetId]);

    const questions = new Map();

    for (const row of questionsResult.rows) {
        if (!questions.has(row.id)) {
            questions.set(row.id, {
                id: row.id,
                content_text: row.content_text,
                created_at: row.created_at,
                options: [],
                media: []
            });
        }

        if (row.option_id) {
            questions.get(row.id).options.push({
                id: row.option_id,
                option_text: row.option_text,
                display_order: row.display_order,
                is_correct: row.is_correct
            });
        }
    }

    for (const media of mediaResult.rows) {
        questions.get(media.question_id).media.push({
            id: media.media_id,
            file_name: media.file_name,
            file_path: media.file_path,
            media_type: media.media_type,
            display_order: media.display_order
        });
    }

    return Array.from(questions.values());
}



async function updateQuestion(userId, questionId, contentText, options) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const questionResult = await client.query(`
            SELECT q.id
            FROM questions q
            JOIN question_sets qs ON qs.id = q.question_set_id
            WHERE q.id = $1 AND qs.user_id = $2
            FOR UPDATE OF q
        `, [questionId, userId]);

        if (questionResult.rows.length === 0) {
            throw new Error("Question not found");
        }

        if (!contentText || !contentText.trim()) {
            throw new Error("Question cannot be empty");
        }

        if (
            !Array.isArray(options) ||
            options.length < 2 ||
            options.some(option =>
                !option.option_text || !option.option_text.trim()
            ) ||
            options.filter(option => option.is_correct === true).length !== 1
        ) {
            throw new Error(
                "Provide at least two non-empty options and exactly one correct answer"
            );
        }

        await client.query(`
            UPDATE questions
            SET content_text = $1
            WHERE id = $2
        `, [contentText.trim(), questionId]);

        await client.query(`
            DELETE FROM answer_options
            WHERE question_id = $1
        `, [questionId]);

        for (let i = 0; i < options.length; i++) {
            await client.query(`
                INSERT INTO answer_options (
                    question_id, option_text, is_correct, display_order
                )
                VALUES ($1, $2, $3, $4)
            `, [
                questionId,
                options[i].option_text.trim(),
                options[i].is_correct,
                i + 1
            ]);
        }

        await client.query("COMMIT");

        return { success: true };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
async function deleteQuestion(userId, questionId) {
    const result = await pool.query(`
        DELETE FROM questions q
        USING question_sets qs
        WHERE q.question_set_id = qs.id
        AND q.id = $1
        AND qs.user_id = $2
        RETURNING q.id
    `, [questionId, userId]);

    if (result.rows.length === 0) {
        throw new Error("Question not found");
    }

    return { success: true };
}


async function deleteAllQuestions(userId, questionSetId) {
    const result = await pool.query(`
        DELETE FROM questions q
        USING question_sets qs
        WHERE q.question_set_id = qs.id
        AND qs.id = $1
        AND qs.user_id = $2
        RETURNING q.id
    `, [questionSetId, userId]);

    return { success: true, deletedCount: result.rows.length };
}

module.exports = { createQuestion, getQuestions, updateQuestion, deleteQuestion, deleteAllQuestions };