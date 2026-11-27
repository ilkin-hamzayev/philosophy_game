const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const questionController = require("../controllers/questionController");

router.use(authMiddleware);

router.post("/", questionController.create);
router.get("/:questionSetId", questionController.getAll);
router.put("/:id", questionController.update);
router.delete("/set/:questionSetId", questionController.removeAll);
router.delete("/:id", questionController.remove);

module.exports = router;
