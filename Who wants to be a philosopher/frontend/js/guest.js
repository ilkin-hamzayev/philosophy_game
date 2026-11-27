
const socket = io();

const joinForm = document.getElementById("joinForm");

const joinScreen = document.getElementById("joinScreen");
const waitingScreen = document.getElementById("waitingScreen");
const gameScreen = document.getElementById("gameScreen");
const resultScreen = document.getElementById("resultScreen");
const finishedScreen = document.getElementById("finishedScreen");

const roomCodeInput = document.getElementById("roomCode");
const nicknameInput = document.getElementById("nickname");
const joinBtn = document.getElementById("joinBtn");
const joinMessage = document.getElementById("joinMessage");

let joined = false;

function showScreen(screen) {
    [
        joinScreen,
        waitingScreen,
        gameScreen,
        resultScreen,
        finishedScreen
    ].forEach(element => element.classList.add("hidden"));

    screen.classList.remove("hidden");
}

// Room code formatting
roomCodeInput.addEventListener("input", () => {
    roomCodeInput.value = roomCodeInput.value
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
});

// Socket connection
socket.on("connect", () => {
    console.log("Guest connected:", socket.id);
});

socket.on("connect_error", (error) => {
    console.error("Socket connection error:", error.message);
    joinMessage.textContent = "Connection failed. Please try again.";
    joinBtn.disabled = false;
});

// JOIN GAME
joinForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (joined) return;

    const roomCode = roomCodeInput.value.trim().toUpperCase();
    const nickname = nicknameInput.value.trim();

    if (roomCode.length !== 6) {
        joinMessage.textContent = "Room code must contain 6 characters.";
        return;
    }

    if (!nickname) {
        joinMessage.textContent = "Please enter your nickname.";
        return;
    }

    if (!socket.connected) {
        joinMessage.textContent = "Connecting to server...";
        joinBtn.disabled = true;

        socket.once("connect", () => {
            joinBtn.disabled = false;
            joinForm.requestSubmit();
        });

        return;
    }

    joinBtn.disabled = true;
    joinMessage.textContent = "Joining game...";

    socket.emit("join-room", {
        roomCode,
        nickname
    }, (response) => {

        if (!response || !response.success) {
            joinMessage.textContent =
                response?.message || "Could not join the game.";

            joinBtn.disabled = false;
            return;
        }

        joined = true;

        document.getElementById("displayRoomCode").textContent =
            response.session.room_code || roomCode;

        document.getElementById("displayNickname").textContent =
            response.player.nickname;

        document.getElementById("displayNickname").dataset.playerId =
            response.player.id;
        window.currentPlayerId = response.player.id;

        showScreen(waitingScreen);

        console.log("Successfully joined:", response);
    });
});

// Host starts the game
socket.on("game-started", (data) => {
    console.log("Game started:", data);
});

// Host selects a player
socket.on("player-selected", (data) => {
    console.log("Selected player:", data);

    if (data.playerId === getPlayerId()) {
        document.getElementById("waitingMessage").textContent =
            "You have been selected!";
    }
});

function getPlayerId() {
    return window.currentPlayerId;
}

// Question received
socket.on("question-started", (data) => {
    const question = data.question;

    if (!question) return;

    window.currentPlayerId =
        document.getElementById("displayNickname").dataset.playerId || window.currentPlayerId;

    showScreen(gameScreen);

    document.getElementById("questionText").textContent =
        question.content_text || question.question_text || question.text || "Question";

    document.getElementById("questionNumber").textContent =
        "QUESTION";

    const optionsContainer =
        document.getElementById("optionsContainer");

    optionsContainer.innerHTML = "";

    const options = question.options || [];

    options.forEach((option, index) => {
        const button = document.createElement("button");

        button.className = "option-button";

        button.textContent =
            option.option_text || option.text || option.content ||
            `Option ${index + 1}`;

        button.addEventListener("click", () => {
            submitAnswer(option.id, button);
        });

        optionsContainer.appendChild(button);
    });
});

// Submit answer
function submitAnswer(selectedOptionId, selectedButton) {
    if (!selectedOptionId) return;

    const buttons = document.querySelectorAll(".option-button");

    buttons.forEach(button => {
        button.disabled = true;
    });

    selectedButton.classList.add("selected");

    socket.emit("submit-answer", {
        selectedOptionId
    }, (response) => {
        if (!response || !response.success) {
            document.getElementById("answerMessage").textContent =
                response?.message || "Could not submit answer.";
        }
    });
}

// Answer result
socket.on("answer-result", (data) => {
    console.log("Answer result:", data);

    showScreen(resultScreen);

    document.getElementById("resultTitle").textContent =
        "ANSWER SUBMITTED";

    document.getElementById("resultText").textContent =
        "Your answer has been recorded.";
});

// Attempt ended
socket.on("attempt-ended", () => {
    showScreen(resultScreen);

    document.getElementById("resultTitle").textContent =
        "YOUR TURN IS OVER";

    document.getElementById("resultText").textContent =
        "Waiting for the next player...";
});

// Waiting for teacher
socket.on("waiting-for-teacher-selection", () => {
    showScreen(waitingScreen);

    document.getElementById("waitingMessage").textContent =
        "Waiting for the teacher to select the next player...";
});

// All players finished
socket.on("all-players-finished", () => {
    showScreen(finishedScreen);
});

// Game finished
socket.on("game-finished", () => {
    showScreen(finishedScreen);
});

// Disconnection
socket.on("disconnect", () => {
    console.log("Guest disconnected");
});
