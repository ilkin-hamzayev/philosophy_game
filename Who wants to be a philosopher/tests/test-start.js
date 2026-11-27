const { startSession } = require("../backend/services/sessionService");
async function test() {
    try {
        const session = await startSession("63D4AF",
            "5e21a54d-e0c9-420f-b963-2e9922948f73");
        console.log("Session started:", session)
    } catch (error) {
        console.error("Start failed:", error.message)
    }
}
test();