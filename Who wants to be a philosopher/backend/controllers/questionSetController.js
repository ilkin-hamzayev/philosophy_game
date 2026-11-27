const service = require("../services/questionSetService");

async function create(req, res) {
    try {
        const { title, description } = req.body;
        const result = await service.createQuestionSet(
            req.userId, title, description
        );
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function getAll(req, res) {
    try {
        const result = await service.getQuestionSets(req.userId);
        res.json(result);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
}

async function update(req, res) {
    try {
        const { title, description } = req.body;
        const result = await service.updateQuestionSet(
            req.userId, req.params.id, title, description
        );
        res.json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

async function remove(req, res) {
    try {
        const result = await service.deleteQuestionSet(
            req.userId, req.params.id
        );
        res.json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
}

module.exports = { create, getAll, update, remove };