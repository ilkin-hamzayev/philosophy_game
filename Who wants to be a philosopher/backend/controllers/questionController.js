const questionService = require("../services/questionService");

async function create(req, res) {
    try {
        const { questionSetId, contentText, options } = req.body;

        const question = await questionService.createQuestion(
            req.userId,
            questionSetId,
            contentText,
            options
        );

        res.status(201).json(question);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function getAll(req, res) {
    try {
        const { questionSetId } = req.params;

        const questions = await questionService.getQuestions(
            req.userId,
            questionSetId
        );

        res.status(200).json(questions);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function update(req, res) {
    try {
        const { contentText, options } = req.body;
        const { id } = req.params;

        const result = await questionService.updateQuestion(
            req.userId,
            id,
            contentText,
            options
        );

        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function remove(req, res) {
    try {
        const { id } = req.params;

        const result = await questionService.deleteQuestion(
            req.userId,
            id
        );

        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function removeAll(req, res) {
    try {
        const result = await questionService.deleteAllQuestions(
            req.userId,
            req.params.questionSetId
        );
        res.status(200).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

module.exports = {
    removeAll,
    create,
    getAll,
    update,
    remove
};
