require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const { Pool } = require("pg");

const useUrl = !!process.env.DATABASE_URL;
const pool = new Pool(
    useUrl
        ? {
              connectionString: process.env.DATABASE_URL,
              ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: false }
          }
        : {
              user: process.env.DB_USER || "postgres",
              host: process.env.DB_HOST || "localhost",
              database: process.env.DB_NAME || "philosopher_game",
              password: process.env.DB_PASSWORD,
              port: Number(process.env.DB_PORT) || 5432
          }
);

module.exports = pool;
