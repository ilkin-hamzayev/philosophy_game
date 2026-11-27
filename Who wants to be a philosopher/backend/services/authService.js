const pool = require("../config/db");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { log } = require("node:console");
async function register(username, email, password) {
    if (!username || !email || !password) {
        throw new Error("All fields are required");
    }

    const existingUser = await pool.query(`
        SELECT id
        FROM users
        WHERE email = $1
    `, [email]);

    if (existingUser.rows.length > 0) {
        throw new Error("Email already registered");
    }
    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(`
        INSERT INTO users (username, email, password_hash)
        VALUES ($1, $2, $3)
        RETURNING id, username, email
    `, [username, email, passwordHash]);

    return result.rows[0];
}

async function login(email, password) {
    console.log("yes")
    const result = await pool.query(`
        SELECT id, username, email, password_hash
        FROM users
        WHERE email = $1
    `, [email]);

    console.log("no")
    if (result.rows.length === 0) {
        throw new Error("Invalid email or password");
    }
    console.log("of")
    const user = result.rows[0];

    
    const isValid = await bcrypt.compare(
        password,
        user.password_hash
    );

    if (!isValid) {
        throw new Error("Invalid email or password");
    }
    const token = jwt.sign(
        { userId: user.id },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
    );
    

    return {
        user: {
            id: user.id,
            username: user.username,
            email: user.email
        },
        token
    };
}

module.exports = { register, login };