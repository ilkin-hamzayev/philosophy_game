const pool = require("../config/db");

async function createQuestionSet(userId, title, description) {
    const result = await pool.query(`
        INSERT INTO question_sets (user_id, title, description)
        VALUES ($1, $2, $3)
        RETURNING *
    `, [userId, title, description || null]);

    return result.rows[0];
}

async function getQuestionSets(userId) {
    const result = await pool.query(`
        SELECT *
        FROM question_sets
        WHERE user_id = $1
        ORDER BY created_at DESC
    `, [userId]);

    return result.rows;
}

async function updateQuestionSet(userId, setId, title, description) {
    const result = await pool.query(`
        UPDATE question_sets
        SET title = $1, description = $2
        WHERE id = $3 AND user_id = $4
        RETURNING *
    `, [title, description || null, setId, userId]);

    if (result.rows.length === 0) {
        throw new Error("Question set not found");
    }

    return result.rows[0];
}

async function deleteQuestionSet(userId, setId) {
    const result = await pool.query(`
        DELETE FROM question_sets
        WHERE id = $1 AND user_id = $2
        RETURNING id
    `, [setId, userId]);

    if (result.rows.length === 0) {
        throw new Error("Question set not found");
    }

    return { success: true };
}

module.exports = {
    createQuestionSet,
    getQuestionSets,
    updateQuestionSet,
    deleteQuestionSet
};