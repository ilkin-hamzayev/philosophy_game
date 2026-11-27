const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const authMiddleware = require("../middleware/authMiddleware");
const uploadController = require("../controllers/uploadController");

const uploadDirectory = path.join(__dirname, "../../uploads/media");

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();

        let folder;

        if ([".jpg", ".jpeg", ".png", ".gif", ".webp"].includes(extension)) {
            folder = "images";
        } else if ([".mp3", ".wav", ".ogg"].includes(extension)) {
            folder = "audio";
        } else if ([".mp4", ".webm", ".mov"].includes(extension)) {
            folder = "video";
        } else {
            return cb(new Error("Unsupported media file type"));
        }

        const destination = path.join(uploadDirectory, folder);

        fs.mkdirSync(destination, { recursive: true });

        cb(null, destination);
    },

    filename: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();
        cb(null, `${crypto.randomUUID()}${extension}`);
    }
});

const upload = multer({
    storage,

    fileFilter: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();

        const allowedExtensions = [
            ".jpg", ".jpeg", ".png", ".gif", ".webp",
            ".mp3", ".wav", ".ogg",
            ".mp4", ".webm", ".mov"
        ];

        if (!allowedExtensions.includes(extension)) {
            return cb(new Error("Unsupported media file extension"));
        }

        cb(null, true);
    },

    limits: {
        fileSize: 50 * 1024 * 1024
    }
});

router.use(authMiddleware);

router.post(
    "/media",
    (req, res, next) => {
        upload.array("media", 50)(req, res, async (err) => {
            if (err) {
                if (req.files) {
                    await Promise.all(
                        req.files.map(file =>
                            fs.promises.unlink(file.path).catch(() => {})
                        )
                    );
                }

                return res.status(400).json({
                    message: err.message
                });
            }

            next();
        });
    },
    uploadController.uploadMedia
);

module.exports = router;
