const readXlsxFile = require("read-excel-file/node");
const pool = require("../config/db");

async function parseAndValidateExcel(filePath) {
    const rows = await readXlsxFile(filePath);

    if (rows.length < 2) {
        throw new Error("Excel file contains no questions");
    }

    const expectedHeaders = [
        "ID",
        "Question",
        "Option A",
        "Option B",
        "Option C",
        "Option D",
        "Correct Answer",
        "Media Files"
    ];

    const headers = rows[0].map(value =>
        String(value ?? "").trim()
    );

    if (
        headers.length !== expectedHeaders.length ||
        !expectedHeaders.every((header, index) =>
            headers[index] === header
        )
    ) {
        throw new Error("Invalid Excel column structure");
    }

    const questions = [];

    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];

        const id = row[0];
        const question = row[1];
        const rawOptions = row.slice(2, 6);
        const correctAnswer = row[6];
        const mediaCell = row[7];

        // Validate ID
        if (!Number.isInteger(id) || id !== i) {
            throw new Error(
                `Row ${i + 1}: ID must be unique and incremental`
            );
        }

        // Validate question
        if (
            typeof question !== "string" ||
            !question.trim()
        ) {
            throw new Error(
                `Row ${i + 1}: Question cannot be empty`
            );
        }

        // Normalize options
        const optionTexts = rawOptions.map(option =>
            option == null ? "" : String(option).trim()
        );

        // Check for gaps between options
        const emptyOptionFound = optionTexts.some(
            (option, index) =>
                !option &&
                optionTexts.slice(index + 1).some(Boolean)
        );

        if (emptyOptionFound) {
            throw new Error(
                `Row ${i + 1}: Options cannot have gaps`
            );
        }

        if (optionTexts.filter(Boolean).length < 2) {
            throw new Error(
                `Row ${i + 1}: At least two options are required`
            );
        }

        // Validate correct answer
        const answer = String(correctAnswer ?? "")
            .trim()
            .toUpperCase();

        if (!["A", "B", "C", "D"].includes(answer)) {
            throw new Error(
                `Row ${i + 1}: Invalid correct answer`
            );
        }

        const correctIndex = "ABCD".indexOf(answer);

        if (!optionTexts[correctIndex]) {
            throw new Error(
                `Row ${i + 1}: Correct answer option is empty`
            );
        }

        // Prepare options for questionService
        const options = optionTexts
            .map((optionText, index) => ({
                option_text: optionText,
                is_correct: index === correctIndex
            }))
            .filter(option => option.option_text);

        // Read media filenames
        const mediaFiles = mediaCell
            ? String(mediaCell)
                .split(";")
                .map(file => file.trim())
                .filter(Boolean)
            : [];

        questions.push({
            excelId: id,
            contentText: question.trim(),
            options,
            mediaFiles
        });
    }

    return questions;
}


async function importQuestions(userId, questionSetId, filePath) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Verify question set ownership
        const setResult = await client.query(`
            SELECT id
            FROM question_sets
            WHERE id = $1 AND user_id = $2
        `, [questionSetId, userId]);

        if (setResult.rows.length === 0) {
            throw new Error("Question set not found");
        }

        // Parse and validate Excel
        const questions = await parseAndValidateExcel(filePath);

        const importedQuestions = [];

        for (const item of questions) {
            // Insert question
            const questionResult = await client.query(`
                INSERT INTO questions (question_set_id, content_text)
                VALUES ($1, $2)
                RETURNING id
            `, [questionSetId, item.contentText]);

            const questionId = questionResult.rows[0].id;

            // Insert answer options
            for (let i = 0; i < item.options.length; i++) {
                const option = item.options[i];

                await client.query(`
                    INSERT INTO answer_options (
                        question_id,
                        option_text,
                        is_correct,
                        display_order
                    )
                    VALUES ($1, $2, $3, $4)
                `, [
                    questionId,
                    option.option_text,
                    option.is_correct,
                    i + 1
                ]);
            }

            // Register expected media filenames
            for (let i = 0; i < item.mediaFiles.length; i++) {
                await client.query(`
                    INSERT INTO question_expected_media (
                        question_id,
                        file_name,
                        display_order
                    )
                    VALUES ($1, $2, $3)
                `, [
                    questionId,
                    item.mediaFiles[i],
                    i + 1
                ]);
            }

            importedQuestions.push({
                excelId: item.excelId,
                questionId
            });
        }

        await client.query("COMMIT");

        return {
            importedCount: importedQuestions.length,
            questions: importedQuestions
        };

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}


module.exports = { parseAndValidateExcel, importQuestions };
