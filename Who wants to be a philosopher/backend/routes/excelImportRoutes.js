
const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const authMiddleware = require("../middleware/authMiddleware");
const excelImportController = require("../controllers/excelImportController");

const uploadDirectory = path.join(__dirname, "../../uploads/excel");

fs.mkdirSync(uploadDirectory, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDirectory);
    },
    filename: (req, file, cb) => {
        cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: 10 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        if (path.extname(file.originalname).toLowerCase() !== ".xlsx") {
            return cb(new Error("Only .xlsx files are allowed"));
        }

        cb(null, true);
    }
});

router.use(authMiddleware);

router.post(
    "/preview",
    upload.single("excel"),
    excelImportController.preview
);
router.post(
    "/import",
    upload.single("excel"),
    excelImportController.importQuestions
);

module.exports = router;
