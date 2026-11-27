
const uploadService = require("../services/uploadService");
const fs = require("fs/promises");

async function uploadMedia(req, res) {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                message: "Media files are required"
            });
        }

        const { questionSetId } = req.body;

        if (!questionSetId) {
            await Promise.all(
                req.files.map(file =>
                    fs.unlink(file.path).catch(() => {})
                )
            );

            return res.status(400).json({
                message: "Question set ID is required"
            });
        }

        const result = await uploadService.uploadMedia(
            req.userId,
            questionSetId,
            req.files
        );

        return res.status(201).json({
            message: "Media files uploaded successfully",
            ...result
        });

    } catch (error) {
        return res.status(400).json({
            message: error.message
        });
    }
}

module.exports = { uploadMedia };
