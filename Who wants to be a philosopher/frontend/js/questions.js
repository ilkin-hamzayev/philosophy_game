const token = localStorage.getItem("token");
if (!token) location.href = "login.html";
const $ = id => document.getElementById(id);
let all = [];

async function api(url, method = "GET") {
    const r = await fetch(url, { method, headers: { Authorization: "Bearer " + token } });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) { location.href = "login.html"; }
    if (!r.ok) throw new Error(d.message || "Request failed");
    return d;
}
const setId = () => $("setSelect").value;

async function loadSets(keep) {
    const sets = await api("/api/question-sets");
    const sel = $("setSelect");
    sel.innerHTML = "";
    sel.add(new Option("— choose a question set —", ""));
    sets.forEach(s => sel.add(new Option(s.title, s.id)));
    if (keep) sel.value = keep;
    await loadQuestions();
}

async function loadQuestions() {
    all = setId() ? await api("/api/questions/" + setId()) : [];
    render();
}

function render() {
    const term = $("search").value.trim().toLowerCase();
    const shown = all.filter(q => !term || (q.content_text || "").toLowerCase().includes(term));
    $("count").textContent = setId() ? `${all.length} question(s) in this set` + (term ? ` — ${shown.length} match` : "") : "Choose a set to see its questions.";
    const list = $("list");
    list.innerHTML = "";
    shown.forEach(q => {
        const card = document.createElement("div");
        card.className = "q";
        const head = document.createElement("div");
        head.className = "q-head";
        const t = document.createElement("strong");
        t.textContent = (all.indexOf(q) + 1) + ". " + q.content_text;
        const del = document.createElement("button");
        del.textContent = "✕";
        del.className = "danger";
        del.onclick = async () => {
            if (!confirm("Delete this question?")) return;
            try { await api("/api/questions/" + q.id, "DELETE"); await loadQuestions(); } catch (e) { $("msg").textContent = e.message; }
        };
        head.append(t, del);
        card.append(head);
        const ol = document.createElement("ol");
        (q.options || []).forEach(o => {
            const li = document.createElement("li");
            li.textContent = o.option_text;
            if (o.is_correct) li.className = "ok";
            ol.append(li);
        });
        card.append(ol);
        if (q.media && q.media.length) {
            const m = document.createElement("div");
            m.className = "media";
            m.textContent = "Media: " + q.media.map(x => x.file_name).join(", ");
            card.append(m);
        }
        list.append(card);
    });
}

$("setSelect").onchange = () => loadQuestions().catch(e => ($("msg").textContent = e.message));
$("search").oninput = render;
$("clearSetBtn").onclick = async () => {
    if (!setId()) return ($("msg").textContent = "Select a question set first.");
    if (!confirm("Delete ALL questions in this set? This cannot be undone.")) return;
    try { const r = await api("/api/questions/set/" + setId(), "DELETE"); $("msg").textContent = r.deletedCount + " question(s) deleted."; await loadQuestions(); }
    catch (e) { $("msg").textContent = e.message; }
};
$("deleteSetBtn").onclick = async () => {
    if (!setId()) return ($("msg").textContent = "Select a question set first.");
    if (!confirm("Delete this whole set and all its questions? This cannot be undone.")) return;
    try { await api("/api/question-sets/" + setId(), "DELETE"); $("msg").textContent = "Set deleted."; await loadSets(""); }
    catch (e) { $("msg").textContent = e.message; }
};
loadSets().catch(e => ($("msg").textContent = e.message));
