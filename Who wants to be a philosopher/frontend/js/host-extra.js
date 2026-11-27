// Host extras: question sets, manual questions, live game control (socket), sounds.
(function () {
    const $ = id => document.getElementById(id);
    const api = async (url, method = "GET", body) => {
        const r = await fetch(url, {
            method,
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: body ? JSON.stringify(body) : undefined
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message || "Request failed");
        return d;
    };
    const list = d => Array.isArray(d) ? d : (d.questionSets || d.sets || d.questions || d.data || []);

    // ---------- Question sets ----------
    async function loadSets(selectId) {
        const sets = list(await api("/api/question-sets"));
        const sel = $("setSelect"), keep = selectId || sel.value;
        sel.innerHTML = '<option value="">— choose a question set —</option>' +
            sets.map(s => `<option value="${s.id}">${s.title}</option>`).join("");
        if (keep) sel.value = keep;
        loadQuestions();
    }
    async function loadQuestions() {
        const box = $("setQuestions"), sid = $("setSelect").value;
        if (!sid) { box.innerHTML = ""; return; }
        const qs = list(await api("/api/questions/" + sid));
        box.innerHTML = qs.length
            ? "<strong>" + qs.length + " question(s) in this set</strong>" + qs.map((q, i) =>
                `<div class="qrow"><span>${i + 1}. ${q.content_text || q.contentText || ""}</span>
                 <button data-del="${q.id}">✕</button></div>`).join("")
            : "<em>No questions yet — add one below or import an Excel file.</em>";
    }
    $("setSelect").addEventListener("change", () => loadQuestions().catch(() => {}));
    $("createSetBtn").addEventListener("click", async () => {
        const title = $("newSetTitle").value.trim();
        if (!title) return ($("setMessage").textContent = "Enter a set name.");
        try {
            const s = await api("/api/question-sets", "POST", { title, description: "" });
            $("newSetTitle").value = ""; $("setMessage").textContent = "Set created.";
            await loadSets(String(s.id ?? s.questionSet?.id));
        } catch (e) { $("setMessage").textContent = e.message; }
    });
    $("setQuestions").addEventListener("click", async e => {
        const id = e.target.dataset.del;
        if (!id || !confirm("Delete this question?")) return;
        try { await api("/api/questions/" + id, "DELETE"); loadQuestions(); } catch (er) { alert(er.message); }
    });

    // ---------- Manual question ----------
    $("addQuestionBtn").addEventListener("click", async () => {
        const msg = $("mqMessage"), sid = $("setSelect").value;
        if (!sid) return (msg.textContent = "Select a question set first.");
        const text = $("mqText").value.trim();
        const letters = ["A", "B", "C", "D"], correct = $("mqCorrect").value;
        const options = letters.map(l => ({ option_text: $("mq" + l).value.trim(), is_correct: l === correct }))
            .filter(o => o.option_text);
        if (!text) return (msg.textContent = "Write the question.");
        if (options.length < 2) return (msg.textContent = "Add at least two options.");
        if (!options.some(o => o.is_correct)) return (msg.textContent = "The correct answer option is empty.");
        try {
            await api("/api/questions", "POST", { questionSetId: sid, contentText: text, options });
            ["mqText", "mqA", "mqB", "mqC", "mqD"].forEach(i => ($(i).value = ""));
            msg.textContent = "Question added ✔"; loadQuestions();
        } catch (e) { msg.textContent = e.message; }
    });
    $("importExcelBtn").addEventListener("click", () => setTimeout(() => loadQuestions().catch(() => {}), 2000));

    $("uploadMediaBtn").addEventListener("click", async () => {
        const sid = $("setSelect").value, files = $("mediaFiles").files, msg = $("mediaMessage");
        if (!sid) return (msg.textContent = "Select a question set first.");
        if (!files.length) return (msg.textContent = "Choose files first.");
        try {
            for (let i = 0; i < files.length; i += 10) {
                const f = new FormData(); f.append("questionSetId", sid);
                [...files].slice(i, i + 10).forEach(x => f.append("media", x));
                const r = await fetch("/api/uploads/media", { method: "POST", headers: { Authorization: "Bearer " + token }, body: f });
                const d = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(d.message || "Upload failed");
            }
            msg.textContent = files.length + " file(s) uploaded ✔";
        } catch (e) { msg.textContent = e.message; }
    });

    // ---------- Live game (socket) ----------
    let socket = null, started = false;
    const log = t => { const l = $("hostLog"); l.innerHTML = "<div>" + t + "</div>" + l.innerHTML; };
    function connect() {
        if (socket) return socket;
        socket = io({ auth: { token } });
        socket.on("connect_error", e => ($("gameStatus").textContent = "Connection error: " + e.message));
        socket.on("player-joined", d => { log("👋 " + (d.nickname || "A player") + " joined"); refreshPlayers(); });
        socket.on("player-selected", d => { $("activePlayerName").textContent = d.nickname || "Player"; $("activePlayerStatus").textContent = "Playing now"; });
        socket.on("question-started", () => { Sound.play("question"); Sound.startBg(); });
        socket.on("answer-result", d => {
            const ok = d.isCorrect ?? d.is_correct ?? d.correct;
            if (typeof ok === "boolean") { Sound.play(ok ? "correct" : "wrong"); log(ok ? "✅ Correct answer" : "❌ Wrong answer"); }
        });
        socket.on("lifeline-used", d => { Sound.play("lifeline"); log("🆘 Lifeline used: " + d.lifelineType); if (d.lifelineType === "ask_host") alert("The player is asking YOU for help (Ask Host)!"); });
        socket.on("attempt-ended", () => { Sound.play("lose"); $("activePlayerStatus").textContent = "Turn finished"; refreshPlayers(); });
        socket.on("waiting-for-teacher-selection", () => { $("activePlayerStatus").textContent = "Select the next player"; $("selectPlayerBtn").disabled = false; refreshPlayers(); });
        socket.on("all-players-finished", () => { Sound.stopBg(); Sound.play("win"); $("gameStatus").textContent = "All players finished"; });
        socket.on("game-finished", () => { Sound.stopBg(); Sound.play("win"); $("gameStatus").textContent = "Game finished"; });
        return socket;
    }
    function refreshPlayers() {
        if (!socket || !started) return;
        socket.emit("get-players", {}, res => {
            const box = $("playersList");
            if (!res || !res.success) return;
            box.innerHTML = res.players.length ? res.players.map(p =>
                `<div class="qrow"><span>${p.nickname}${p.is_connected === false ? " (offline)" : ""}</span>
                 <button data-pick="${p.id}">PLAY</button></div>`).join("") : "<em>No players yet — share the room code.</em>";
        });
    }
    $("playersList").addEventListener("click", e => {
        const id = e.target.dataset.pick; if (!id) return;
        socket.emit("select-player", { playerId: id }, res => {
            if (!res || !res.success) log("⚠ " + ((res && res.message) || "Could not select player"));
        });
    });
    $("startGameBtn").addEventListener("click", () => {
        if (!currentSession) return;
        connect().emit("start-game", { roomCode: currentSession.room_code }, res => {
            if (!res || !res.success) { sessionMessage.textContent = (res && res.message) || "Could not start game"; return; }
            started = true; Sound.play("start"); Sound.startBg();
            $("gameStatus").textContent = "Game running";
            startGameBtn.disabled = true; finishGameBtn.disabled = false; selectPlayerBtn.disabled = false;
            sessionMessage.textContent = "Game started!"; refreshPlayers();
        });
    });
    $("selectPlayerBtn").addEventListener("click", refreshPlayers);
    $("finishGameBtn").addEventListener("click", () => {
        if (!socket || !confirm("Finish the game for everyone?")) return;
        socket.emit("finish-game", {}, res => { if (res && res.success) { Sound.stopBg(); finishGameBtn.disabled = true; } });
    });
    // players can join before start: connect early so the host sees joins and the list updates
    $("createSessionBtn").addEventListener("click", () => setTimeout(() => { if (currentSession) { /* waiting room */ } }, 1500));

    loadSets().catch(e => ($("setMessage").textContent = e.message));
})();
