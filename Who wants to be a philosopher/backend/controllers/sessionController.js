const sessionService = require("../services/sessionService");

async function createSession(req, res) {
    try {
        const { title } = req.body;
        const hostId = req.userId;

        if (!title || !title.trim()) {
            return res.status(400).json({
                message: "Session title is required"
            });
        }

        const session = await sessionService.createSession(
            hostId,
            title.trim()
        );

        return res.status(201).json({
            message: "Session created successfully",
            session
        });

    } catch (error) {
        console.error("CREATE SESSION ERROR:", error);

        return res.status(500).json({
            message: error.message || "Failed to create session"
        });
    }
}

module.exports = {
    createSession
};
