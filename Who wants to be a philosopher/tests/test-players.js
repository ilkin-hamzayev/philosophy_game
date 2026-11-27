const { getSessionPlayers } = require("../backend/services/sessionService");

async function test() {
    try {
        const players = await getSessionPlayers("29928B");
        console.log("Players in session:", players);
    } catch (error) {
        console.error("Error:", error.message);
    }
}

test();