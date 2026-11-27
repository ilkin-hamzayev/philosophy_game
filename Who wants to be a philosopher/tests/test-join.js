const { joinSession } = require("../backend/services/sessionService");

async function test() {
    try {
        const result = await joinSession("TEST01", "Tester");
        console.log("Player joined:", result)
    } catch (error) {
        console.error("Join failed:", error.message)
    }
}
test();