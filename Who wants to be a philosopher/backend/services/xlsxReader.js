// Dependency-free .xlsx reader (zip + XML via Node's built-in zlib).
// Returns rows of the first non-empty sheet as arrays of cell values (string | number | boolean | null).
const fs = require("fs/promises");
const zlib = require("zlib");

function readZip(buf) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Not a valid .xlsx file");
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const files = new Map();
    for (let n = 0; n < count; n++) {
        if (buf.readUInt32LE(p) !== 0x02014b50) break;
        const method = buf.readUInt16LE(p + 10);
        const csize = buf.readUInt32LE(p + 20);
        const nlen = buf.readUInt16LE(p + 28);
        const elen = buf.readUInt16LE(p + 30);
        const clen = buf.readUInt16LE(p + 32);
        const lho = buf.readUInt32LE(p + 42);
        const name = buf.toString("utf8", p + 46, p + 46 + nlen);
        const dStart = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
        files.set(name, { method, data: buf.subarray(dStart, dStart + csize) });
        p += 46 + nlen + elen + clen;
    }
    return {
        has: n => files.has(n),
        names: () => [...files.keys()],
        text(n) {
            const f = files.get(n);
            if (!f) return null;
            const raw = f.method === 0 ? f.data : zlib.inflateRawSync(f.data);
            return raw.toString("utf8");
        }
    };
}

const decode = s => s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

// concatenated text of all <t> elements (ignores phonetic <rPh> runs)
function textOf(xml) {
    xml = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "");
    let out = "";
    for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
    return decode(out);
}

function colIndex(ref) {
    const letters = /^[A-Z]+/i.exec(ref)[0].toUpperCase();
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

function parseSheet(xml, shared) {
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
        const row = [];
        const body = rm[1] || "";
        for (const cm of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const attrs = cm[1], inner = cm[2] || "";
            const ref = /\br="([A-Z]+\d+)"/i.exec(attrs);
            const type = (/\bt="([^"]*)"/.exec(attrs) || [])[1];
            let val = null;
            if (type === "inlineStr") {
                val = /<is[\s>]/.test(inner) ? textOf(inner) : null;
            } else {
                const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
                if (v) {
                    const raw = decode(v[1]);
                    if (type === "s") val = shared[Number(raw)] ?? null;
                    else if (type === "b") val = raw === "1";
                    else if (type === "str" || type === "e") val = raw;
                    else val = raw !== "" && !isNaN(raw) ? Number(raw) : raw;
                }
            }
            const idx = ref ? colIndex(ref[1]) : row.length;
            while (row.length < idx) row.push(null);
            row[idx] = val;
        }
        rows.push(row);
    }
    return rows;
}

async function readXlsxRows(filePath) {
    const zip = readZip(await fs.readFile(filePath));
    if (!zip.has("xl/workbook.xml")) throw new Error("Not a valid .xlsx file");

    const shared = [];
    const sst = zip.text("xl/sharedStrings.xml");
    if (sst) for (const m of sst.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) shared.push(textOf(m[1] || ""));

    // sheets in workbook order; fall back to file-name order
    let paths = [];
    const wb = zip.text("xl/workbook.xml"), rels = zip.text("xl/_rels/workbook.xml.rels") || "";
    for (const m of wb.matchAll(/<sheet\b[^>]*?\br:id="([^"]+)"/g)) {
        const rel = new RegExp(`<Relationship\\b[^>]*?Id="${m[1]}"[^>]*>`).exec(rels);
        const target = rel && /Target="([^"]+)"/.exec(rel[0]);
        if (target) {
            const t = target[1].replace(/^\//, "");
            paths.push(t.startsWith("xl/") ? t : "xl/" + t);
        }
    }
    if (!paths.length) paths = zip.names().filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort();

    for (const p of paths) {
        const xml = zip.text(p);
        if (!xml) continue;
        const rows = parseSheet(xml, shared).filter(r => r.some(c => c !== null && String(c).trim() !== ""));
        if (rows.length) return rows;
    }
    return [];
}

module.exports = { readXlsxRows };
