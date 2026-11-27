const bcrypt = require("bcryptjs");
const pool = require("../backend/config/db");

async function updatePassword() {
    const email = "ilkinhamzayevv@gmail.com";
    const password = "3639200712";

    const hash = await bcrypt.hash(password, 12);

    await pool.query(
        `UPDATE users SET password_hash = $1 WHERE email = $2`,
        [hash, email]
    );

    const result = await bcrypt.compare(password, hash);

    console.log("Hash saved and verified:", result);

    process.exit();
}

updatePassword();