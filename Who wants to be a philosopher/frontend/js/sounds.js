// Game sound effects: original sounds synthesized with Web Audio (no files, no copyright issues).
// To use your own audio instead, drop mp3 files in frontend/sounds/ named like the keys below
// (bg.mp3, question.mp3, correct.mp3, wrong.mp3, tick.mp3, lifeline.mp3, win.mp3, lose.mp3, start.mp3).
(function () {
    let ctx = null, muted = localStorage.getItem("muted") === "1", bgTimer = null, bgStep = 0, bgAudio = null;
    const files = {};
    const names = ["bg", "question", "correct", "wrong", "tick", "lifeline", "win", "lose", "start"];
    names.forEach(n => fetch("/sounds/" + n + ".mp3", { method: "HEAD" })
        .then(r => { if (r.ok && /audio/.test(r.headers.get("content-type") || "")) files[n] = "/sounds/" + n + ".mp3"; })
        .catch(() => {}));

    function ac() {
        if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === "suspended") ctx.resume();
        return ctx;
    }
    function tone(freq, start, dur, type = "sine", vol = 0.15) {
        const c = ac(), o = c.createOscillator(), g = c.createGain();
        o.type = type; o.frequency.value = freq;
        const t = c.currentTime + start;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(c.destination);
        o.start(t); o.stop(t + dur + 0.05);
    }
    const seq = (notes, step, dur, type, vol) => notes.forEach((f, i) => tone(f, i * step, dur, type, vol));
    const synth = {
        start: () => seq([196, 262, 330, 392, 523], 0.14, 0.4, "triangle", 0.18),
        question: () => { tone(110, 0, 0.9, "sawtooth", 0.08); tone(165, 0.05, 0.9, "sine", 0.12); tone(220, 0.1, 0.9, "sine", 0.1); },
        correct: () => seq([523, 659, 784, 1047], 0.11, 0.35, "triangle", 0.2),
        wrong: () => { tone(196, 0, 0.35, "sawtooth", 0.18); tone(147, 0.25, 0.7, "sawtooth", 0.18); },
        tick: () => tone(880, 0, 0.06, "square", 0.07),
        lifeline: () => seq([440, 587, 440, 587, 740], 0.09, 0.2, "sine", 0.16),
        win: () => seq([523, 523, 523, 659, 784, 659, 784, 1047], 0.16, 0.5, "triangle", 0.2),
        lose: () => seq([392, 349, 330, 262], 0.28, 0.6, "sawtooth", 0.14)
    };
    const bgNotes = [110, 131, 110, 165, 110, 131, 98, 147];   // tense looping bass pattern
    function play(name) {
        if (muted) return;
        try {
            if (files[name]) { new Audio(files[name]).play().catch(() => {}); return; }
            synth[name] && synth[name]();
        } catch (e) {}
    }
    function startBg() {
        if (muted || bgTimer || bgAudio) return;
        if (files.bg) { bgAudio = new Audio(files.bg); bgAudio.loop = true; bgAudio.volume = 0.3; bgAudio.play().catch(() => {}); return; }
        try { ac(); } catch (e) { return; }
        bgTimer = setInterval(() => {
            const f = bgNotes[bgStep++ % bgNotes.length];
            tone(f, 0, 0.5, "triangle", 0.07);
            if (bgStep % 2 === 0) tone(f * 2, 0.25, 0.3, "sine", 0.03);
        }, 500);
    }
    function stopBg() {
        if (bgTimer) clearInterval(bgTimer); bgTimer = null;
        if (bgAudio) { bgAudio.pause(); bgAudio = null; }
    }
    function setMuted(m) { muted = m; localStorage.setItem("muted", m ? "1" : "0"); if (m) stopBg(); }
    document.addEventListener("click", () => { try { ac(); } catch (e) {} }, { once: true });

    window.Sound = { play, startBg, stopBg, toggle() { setMuted(!muted); btn.textContent = muted ? "🔇" : "🔊"; if (!muted) startBg(); }, get muted() { return muted; } };
    const btn = document.createElement("button");
    btn.textContent = muted ? "🔇" : "🔊";
    btn.title = "Sound on/off";
    btn.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:9999;width:44px;height:44px;border-radius:50%;border:1px solid #888;background:#111;color:#fff;font-size:20px;cursor:pointer";
    btn.onclick = () => window.Sound.toggle();
    document.addEventListener("DOMContentLoaded", () => document.body.appendChild(btn));
})();
