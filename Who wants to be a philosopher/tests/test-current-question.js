const { getCurrentQuestion } = require("../backend/services/sessionService");
const pool = require("../backend/config/db");

async function test() {
    try {
        const result = await getCurrentQuestion(
            '7d4f3d9f-7ed7-4a63-b825-6d7db608412e'
        );
        console.log('Question:');
        console.dir(result, { depth: null });
    } catch(error) {
        console.error("Error:", error.message)
    } finally {
        await pool.end()
    }
}
test();