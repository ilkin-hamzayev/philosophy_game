require("dotenv").config({
    path: require("path").join(__dirname, ".env")
});

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);

const io = new Server(server);
const registerSocketHandlers = require("./socket/socketHandler");
registerSocketHandlers(io);

app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const questionSetRoutes = require("./routes/questionSetRoutes");
const questionRoutes = require("./routes/questionRoutes");
const excelImportRoutes = require("./routes/excelImportRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const sessionRoutes = require("./routes/sessionRoutes");


// Middleware
app.use(express.json());

app.use(express.static(path.join(__dirname, "../frontend")));

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/question-sets", questionSetRoutes);
app.use("/api/questions", questionRoutes);
app.use("/api/excel", excelImportRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/sessions", sessionRoutes);
app.use(
    "/media",
    express.static(path.join(__dirname, "../uploads/media"))
);

app.get("/health", (req, res) => res.json({ ok: true }));

// Create tables on first boot (idempotent)
const pool = require("./config/db");
const fs = require("fs");
pool.query(fs.readFileSync(path.join(__dirname, "../db/schema.sql"), "utf8"))
    .then(() => console.log("Database schema ready"))
    .catch(err => console.error("Schema init failed:", err.message));

// Start server
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

module.exports = { app, server, io };
