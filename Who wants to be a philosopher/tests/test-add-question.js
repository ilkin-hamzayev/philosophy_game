const { addQuestionToSession } = require("../backend/services/sessionService");
const pool = require("../backend/config/db");

async function test() {
    try {
        const result = await addQuestionToSession(
            'a2de8083-2886-471a-b110-f6d8bfcaec3f',
            '276c4199-43ef-4405-8010-f19b23fc075c',
            '967ec349-d478-4f43-9cc7-b62be461bb49',
            1
        );
        console.log("Question added:", result)
    } catch(error) {
        console.error("Error:", error.message);
    } finally {
        await pool.end();
    }
}

test();