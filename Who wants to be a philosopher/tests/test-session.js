const { createSession } = require("../backend/services/sessionService");

async function test() {
    try {
        const session = await createSession("5e21a54d-e0c9-420f-b963-2e9922948f73",
            "Philosophy Test Game");
        console.log("Session created:", session)
    } catch (error) {
        console.error(error.message)
    }
}
test();