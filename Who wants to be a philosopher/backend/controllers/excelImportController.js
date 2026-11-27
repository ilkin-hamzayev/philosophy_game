
const excelImportService = require("../services/excelImportService");
const fs = require("fs/promises");

async function preview(req, res) {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "Excel file is required"
            });
        }

        const questions = await excelImportService.parseAndValidateExcel(
            req.file.path
        );

        return res.status(200).json({
            message: "Excel file is valid",
            totalQuestions: questions.length,
            questions
        });

    } catch (error) {
        return res.status(400).json({
            message: error.message
        });
    } finally {
        if (req.file) {
            await fs.unlink(req.file.path).catch(() => {});
        }
    }
}

async function importQuestions(req, res) {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "Excel file is required"
            });
        }

        const { questionSetId } = req.body;

        if (!questionSetId) {
            return res.status(400).json({
                message: "Question set ID is required"
            });
        }

        const result = await excelImportService.importQuestions(
            req.userId,
            questionSetId,
            req.file.path
        );

        return res.status(201).json({
            message: "Questions imported successfully",
            ...result
        });

    } catch (error) {
        return res.status(400).json({
            message: error.message
        });
    } finally {
        if (req.file) {
            await fs.unlink(req.file.path).catch(() => {});
        }
    }
}

module.exports = { preview, importQuestions };
