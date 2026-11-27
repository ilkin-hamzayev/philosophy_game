const readXlsxFile = require("read-excel-file/node");
const pool = require("../config/db");

async function normalizeRows(filePath) {
    const rx = require("read-excel-file/node");
    const readFile = rx.default || rx;
    const cell = v => (v == null ? "" : String(v).trim());
    const result = await readFile(filePath);
    // v9 returns [{ sheet, data }] for every sheet; older versions return rows of the first sheet
    const sheets = Array.isArray(result) && result[0] && !Array.isArray(result[0]) && result[0].data
        ? result.map(x => x.data)
        : [result];
    for (const sheet of sheets) {
        const rows = (sheet || []).filter(row => row.some(c => cell(c)));
        if (rows.length >= 2) return rows;
    }
    const counts = sheets.map(sh => (sh || []).filter(r => r.some(c => cell(c))).length);
    throw new Error("Excel file contains no questions (sheets found: " + sheets.length +
        ", non-empty rows per sheet: " + counts.join(", ") +
        "). The file needs a header row plus at least one question row.");
}

async function parseAndValidateExcel(filePath) {
    const cell = v => (v == null ? "" : String(v).trim());
    let rows = await normalizeRows(filePath);
    if (rows.length < 2) throw new Error("Excel file contains no questions");

    let h = rows.findIndex(r => r.some(c => /^questions?$/i.test(cell(c))));
    if (h < 0) h = 0;
    const hdr = rows[h].map(c => cell(c).toLowerCase());
    const find = (...n) => hdr.findIndex(x => n.includes(x));
    let c = {
        q: find("question", "questions"), a: find("option a", "a"), b: find("option b", "b"),
        c: find("option c", "c"), d: find("option d", "d"),
        ans: find("correct answer", "correct", "answer"), m: find("media files", "media", "media file")
    };
    if (c.q < 0 || c.a < 0 || c.b < 0 || c.ans < 0) c = { q: 1, a: 2, b: 3, c: 4, d: 5, ans: 6, m: 7 };

    const body = rows.slice(h + 1).filter(r => r.some(x => cell(x)));
    if (!body.length) throw new Error("Excel file contains no questions");

    rows = [["ID", "Question", "Option A", "Option B", "Option C", "Option D", "Correct Answer", "Media Files"]];
    body.forEach((r, i) => {
        const opts = [c.a, c.b, c.c, c.d].map(ix => (ix < 0 ? null : r[ix]));
        let ans = cell(r[c.ans]).toUpperCase().replace(/^(OPTION|ANSWER|CHOICE)\s*[:\-]?\s*/, "").replace(/[.)]$/, "").trim();
        if (/^[1-4]$/.test(ans)) ans = "ABCD"[Number(ans) - 1];
        if (!/^[A-D]$/.test(ans)) {
            const hit = opts.findIndex(o => cell(o).toUpperCase() === ans && ans);
            if (hit >= 0) ans = "ABCD"[hit];
        }
        rows.push([i + 1, r[c.q], ...opts, ans, c.m < 0 ? null : r[c.m]]);
    });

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