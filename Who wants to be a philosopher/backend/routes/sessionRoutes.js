const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const sessionController = require("../controllers/sessionController");

router.post(
    "/",
    authMiddleware,
    sessionController.createSession
);

module.exports = router;
