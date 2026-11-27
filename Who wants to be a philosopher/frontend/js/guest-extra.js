// Guest extras: lifelines, countdown timer, sounds. Loaded after guest.js (uses its global `socket`).
(function () {
    const LIFELINES = [
        ["fifty_fifty", "50:50"], ["ask_audience", "Ask Audience"],
        ["phone_a_friend", "Phone a Friend"], ["ask_host", "Ask Host"]
    ];
    let used = new Set(), lastAttempt = null, isActive = true, countdown = null, current = null;
    const $ = id => document.getElementById(id);

    // Lifeline bar
    const bar = document.createElement("div");
    bar.id = "lifelineBar";
    bar.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin:14px 0";
    LIFELINES.forEach(([type, label]) => {
        const b = document.createElement("button");
        b.type = "button"; b.dataset.type = type; b.textContent = label;
        b.style.cssText = "padding:8px 14px;border-radius:20px;border:1px solid #c9a227;background:#14143a;color:#f5d76e;cursor:pointer";
        b.onclick = () => useLifeline(type, b);
        bar.appendChild(b);
    });
    const msg = $("answerMessage");
    msg.parentNode.insertBefore(bar, msg);
    const info = document.createElement("div");
    info.id = "lifelineInfo";
    info.style.cssText = "text-align:center;margin:8px 0;color:#f5d76e;font-weight:600";
    msg.parentNode.insertBefore(info, msg);

    function useLifeline(type, btn) {
        socket.emit("use-lifeline", { lifelineType: type }, res => {
            if (!res || !res.success) { msg.textContent = (res && res.message) || "Lifeline failed"; return; }
            used.add(type); btn.disabled = true; btn.style.opacity = 0.4;
        });
    }
    function optBtn(id) { return document.querySelector('.option-button[data-option-id="' + id + '"]'); }
    function setCountdown(sec) {
        clearInterval(countdown);
        let left = sec; const t = $("timer"), p = $("progressBar");
        const draw = () => { t.textContent = left; if (p) p.style.width = Math.max(0, (left / sec) * 100) + "%"; };
        draw();
        countdown = setInterval(() => {
            left--; draw();
            if (left <= 5 && left > 0) Sound.play("tick");
            if (left <= 0) clearInterval(countdown);
        }, 1000);
    }

    socket.on("question-timer", d => setCountdown(d.timeLimit || 30));

    socket.on("question-started", data => {
        const q = data.question || {};
        if (data.attemptId !== lastAttempt) { used = new Set(); lastAttempt = data.attemptId; }
        current = q; info.textContent = "";
        const me = $("displayNickname").dataset.playerId;
        isActive = !me || String(me) === String(data.activePlayerId);
        document.querySelectorAll(".option-button").forEach((b, i) => {
            const o = (q.options || [])[i]; if (o) b.dataset.optionId = o.id;
            if (!isActive) b.disabled = true;
        });
        bar.style.display = isActive ? "flex" : "none";
        bar.querySelectorAll("button").forEach(b => { b.disabled = used.has(b.dataset.type); b.style.opacity = b.disabled ? 0.4 : 1; });
        if (!isActive) info.textContent = "Watching the active player…";
        Sound.play("question"); Sound.startBg();
    });

    socket.on("lifeline-used", d => {
        Sound.play("lifeline");
        const mine = String($("displayNickname").dataset.playerId) === String(d.playerId);
        const name = LIFELINES.find(l => l[0] === d.lifelineType)?.[1] || d.lifelineType;
        info.textContent = (mine ? "You used " : "Player used ") + name;
        if (d.removedOptionIds) d.removedOptionIds.forEach(id => { const b = optBtn(id); if (b) { b.disabled = true; b.style.visibility = "hidden"; } });
        if (d.audience) Object.entries(d.audience).forEach(([id, pct]) => { const b = optBtn(id); if (b) b.textContent += "  —  " + pct + "%"; });
        if (d.friendOptionId) { const b = optBtn(d.friendOptionId); info.textContent = "Your friend thinks it's: " + (b ? b.textContent : "?") + " (" + d.friendConfidence + "% sure)"; }
    });

    socket.on("answer-result", d => {
        clearInterval(countdown);
        const ok = d.isCorrect ?? d.is_correct ?? d.correct;
        if (typeof ok === "boolean") {
            Sound.play(ok ? "correct" : "wrong");
            $("resultTitle").textContent = ok ? "CORRECT!" : "WRONG ANSWER";
            $("resultText").textContent = ok ? "Well done!" : "Better luck next time.";
        }
    });
    socket.on("attempt-ended", () => { clearInterval(countdown); Sound.play("lose"); });
    socket.on("game-finished", () => { Sound.stopBg(); Sound.play("win"); });
    socket.on("all-players-finished", () => { Sound.stopBg(); Sound.play("win"); });
})();
