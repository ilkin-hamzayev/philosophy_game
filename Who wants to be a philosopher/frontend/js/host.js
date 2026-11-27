const token = localStorage.getItem("token");
const storedUser = localStorage.getItem("user");

// Authentication check
if (!token || !storedUser) {
    window.location.href = "login.html";
}

let user;

try {
    user = JSON.parse(storedUser);
} catch (error) {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.location.href = "login.html";
}

// Display teacher information
document.getElementById("teacherName").textContent =
    user.username || user.email || "Teacher";


// Logout
document.getElementById("logoutBtn").addEventListener("click", () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");

    window.location.href = "login.html";
});


// Game settings
const gameMode = document.getElementById("gameMode");
const timeLimit = document.getElementById("timeLimit");


// Session elements
const createSessionBtn = document.getElementById("createSessionBtn");
const sessionMessage = document.getElementById("sessionMessage");

const roomCode = document.getElementById("roomCode");
const copyCodeBtn = document.getElementById("copyCodeBtn");

const startGameBtn = document.getElementById("startGameBtn");
const finishGameBtn = document.getElementById("finishGameBtn");
const selectPlayerBtn = document.getElementById("selectPlayerBtn");


// Create session

let currentSession = null;

createSessionBtn.addEventListener("click", async () => {
    const title = prompt("Enter session title:");

    if (!title || !title.trim()) return;
    if (!document.getElementById("setSelect").value) { sessionMessage.textContent = "Select a question set first (section below)."; return; }

    createSessionBtn.disabled = true;
    sessionMessage.textContent = "Creating session...";

    try {
        const response = await fetch("/api/sessions", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify({
                title: title.trim(),
                questionSetId: document.getElementById("setSelect").value || undefined,
                gameMode: gameMode.value,
                timeLimit: Number(timeLimit.value)
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Session creation failed");
        }

        currentSession = data.session;

        roomCode.textContent = currentSession.room_code;

        sessionMessage.textContent =
            "Session created successfully!";

        startGameBtn.disabled = false;

    } catch (error) {
        sessionMessage.textContent = error.message;
    } finally {
        createSessionBtn.disabled = false;
    }
});



// Copy room code

copyCodeBtn.addEventListener("click", async () => {
    const code = roomCode.textContent.trim();

    if (!code) {
        alert("No room code available.");
        return;
    }

    try {
        await navigator.clipboard.writeText(code);

        copyCodeBtn.textContent = "COPIED!";

        setTimeout(() => {
            copyCodeBtn.textContent = "COPY CODE";
        }, 1500);

    } catch (error) {
        // Fallback for browsers where Clipboard API is unavailable
        const textarea = document.createElement("textarea");
        textarea.value = code;

        document.body.appendChild(textarea);
        textarea.select();

        const copied = document.execCommand("copy");
        textarea.remove();

        if (copied) {
            copyCodeBtn.textContent = "COPIED!";
        } else {
            alert("Could not copy room code: " + code);
        }
    }
});






const excelFile = document.getElementById("excelFile");
const previewExcelBtn = document.getElementById("previewExcelBtn");
const importExcelBtn = document.getElementById("importExcelBtn");

const uploadMessage = document.getElementById("uploadMessage");
const excelPreview = document.getElementById("excelPreview");

let selectedExcelFile = null;

excelFile.addEventListener("change", () => {
    selectedExcelFile = excelFile.files[0] || null;

    importExcelBtn.disabled = true;
    excelPreview.textContent = "";

    uploadMessage.textContent = selectedExcelFile
        ? selectedExcelFile.name
        : "No file selected";
});

async function uploadExcel(endpoint) {
    if (!selectedExcelFile) {
        throw new Error("Please select an Excel file");
    }

    const formData = new FormData();
    const sid = document.getElementById("setSelect").value;
    if (!sid) throw new Error("Select or create a question set first");
    formData.append("questionSetId", sid);
    formData.append("excel", selectedExcelFile);

    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: formData
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Upload failed");
    }

    return data;
}

previewExcelBtn.addEventListener("click", async () => {
    try {
        uploadMessage.textContent = "Checking Excel file...";

        const data = await uploadExcel("/api/excel/preview");

        excelPreview.textContent = JSON.stringify(data, null, 2);

        uploadMessage.textContent = "Preview completed.";
        importExcelBtn.disabled = false;

    } catch (error) {
        uploadMessage.textContent = error.message;
    }
});

importExcelBtn.addEventListener("click", async () => {
    try {
        uploadMessage.textContent = "Importing questions...";

        const data = await uploadExcel("/api/excel/import");

        uploadMessage.textContent =
            data.message || "Import completed.";

    } catch (error) {
        uploadMessage.textContent = error.message;
    }
});