
const pool = require("../config/db");
const fs = require("fs/promises");
const path = require("path");
const fileTypeFromFile = (...args) =>
    import("file-type").then(module =>
        module.fileTypeFromFile(...args)
    );

function getMediaType(fileName) {
    const extension = path.extname(fileName).toLowerCase();

    const types = {
        ".jpg": "image",
        ".jpeg": "image",
        ".png": "image",
        ".gif": "image",
        ".webp": "image",
        ".mp3": "audio",
        ".wav": "audio",
        ".ogg": "audio",
        ".mp4": "video",
        ".webm": "video",
        ".mov": "video"
    };

    return types[extension] || null;
}

async function uploadMedia(userId, questionSetId, files) {
    if (!Array.isArray(files) || files.length === 0) {
        throw new Error("At least one media file is required");
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const uploadedNames = new Set();
        const results = [];

        for (const file of files) {
            const fileName = path.basename(file.originalname);
            const mediaType = getMediaType(fileName);

            const detectedType = await fileTypeFromFile(file.path);

            if (!detectedType) {
                throw new Error(`Cannot determine file format: ${fileName}`);
            }

            const actualMediaType = getMediaType(
                `file.${detectedType.ext}`
            );

            if (actualMediaType !== mediaType) {
                throw new Error(`File content does not match its extension: ${fileName}`);
            }

            if (!mediaType) {
                throw new Error(`Unsupported file type: ${fileName}`);
            }

            if (uploadedNames.has(fileName)) {
                throw new Error(`Duplicate filename: ${fileName}`);
            }

            uploadedNames.add(fileName);

            // Find the expected media file in this question set
            const expectedResult = await client.query(`
                SELECT
                    qem.id,
                    qem.question_id,
                    qem.display_order,
                    qem.uploaded_media_id

                FROM question_expected_media qem

                JOIN questions q
                    ON q.id = qem.question_id

                JOIN question_sets qs
                    ON qs.id = q.question_set_id

                WHERE qs.id = $1
                AND qs.user_id = $2
                AND qem.file_name = $3

                FOR UPDATE OF qem
            `, [questionSetId, userId, fileName]);

            if (expectedResult.rows.length === 0) {
                throw new Error(
                    `File was not declared in Excel: ${fileName}`
                );
            }

            if (expectedResult.rows.length > 1) {
                throw new Error(
                    `Filename belongs to multiple questions: ${fileName}`
                );
            }

            const expected = expectedResult.rows[0];

            if (expected.uploaded_media_id !== null) {
                throw new Error(
                    `File has already been uploaded: ${fileName}`
                );
            }

            // Save media metadata
            const mediaResult = await client.query(`
                INSERT INTO media_assets (
                    file_name,
                    file_path,
                    media_type,
                    file_size
                )
                VALUES ($1, $2, $3, $4)
                RETURNING id
            `, [
                fileName,
                path.relative(
                    path.join(__dirname, "../../"),
                    file.path
                ).replace(/\\/g, "/"),
                mediaType,
                file.size
            ]);

            const mediaId = mediaResult.rows[0].id;

            // Connect media to its question
            await client.query(`
                INSERT INTO question_media (
                    question_id,
                    media_id,
                    display_order
                )
                VALUES ($1, $2, $3)
            `, [
                expected.question_id,
                mediaId,
                expected.display_order
            ]);

            // Mark expected media as uploaded
            await client.query(`
                UPDATE question_expected_media
                SET uploaded_media_id = $1
                WHERE id = $2
            `, [mediaId, expected.id]);

            results.push({
                mediaId,
                questionId: expected.question_id,
                fileName,
                mediaType
            });
        }

        await client.query("COMMIT");

        return {
            uploadedCount: results.length,
            files: results
        };

    } catch (error) {
        await client.query("ROLLBACK");

        // Remove all uploaded files if the operation fails
        await Promise.all(
            files.map(file =>
                fs.unlink(file.path).catch(() => {})
            )
        );

        throw error;

    } finally {
        client.release();
    }
}

module.exports = { uploadMedia };
