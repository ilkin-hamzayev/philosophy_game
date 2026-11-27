const { getSessionQuestions } = require('../backend/services/sessionService');

const pool = require("../backend/config/db");

async function test() {
    try {
        const result = await getSessionQuestions(
            '9914d049-d7db-4e45-a661-33834a1e1e92'
        );
        console.log("Session questions:")
        console.dir(result, { depth: null })
    } catch (error) {
        console.error("Error:", error.message)
    } finally {
        await pool.end()
    }
}

test();