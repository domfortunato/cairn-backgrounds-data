// Extract a PDF's text as Cairn-layout markdown that parse-2e.mjs can read.
// Deterministic: positions and fonts only; no OCR, no model. A scanned (image-only)
// PDF yields no text and is reported as such.
//
// What it recovers from geometry:
//   - lines, from baselines; optional two-column reading order (--columns 2)
//   - headings, from type size (bigger than the body text)
//   - emphasis: runs in a font other than the page's body font become **bold**
//     (item names in most Cairn layouts), which the parsers use to find items
//   - roll tables: a line starting "d6" (any dN) is a table header; the roll
//     numbers under it anchor the rows, every other line goes to its nearest row,
//     and cells split where runs start at a recurring x position
// Then normalise() turns that into the cairnrpg.com layout:
//   # Name / > description / ## Starting Gear / ## Names / ## Question Roll 1d6: + table
import fs from "node:fs";

let pdfjs;
const lib = async () => (pdfjs ??= await import("pdfjs-dist/legacy/build/pdf.mjs"));

/**
 * @param {string} file  path to a PDF
 * @param {{pages?: [number, number], columns?: 1|2}} opts
 * @returns {Promise<{markdown: string, raw: string, pages: number, chars: number}>}
 */
export async function extractPdf(file, { pages, columns = 1 } = {}) {
  const { getDocument } = await lib();
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await getDocument({ data, disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;
  const [from, to] = pages ?? [1, doc.numPages];
  const blocks = []; // { kind: "line", size, text } | { kind: "table", die, question, rows: [[n, ...cells]] } | { kind: "page" }
  let chars = 0;
  const perPage = [];
  for (let n = from; n <= Math.min(to, doc.numPages); n++) {
    const page = await doc.getPage(n);
    const { width } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items
      .filter((it) => typeof it.str === "string" && it.str.trim())
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        size: Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10,
        font: it.fontName,
      }));
    chars += items.reduce((k, it) => k + it.str.length, 0);
    perPage.push({ items, width });
    page.cleanup();
  }
  // The body font is the one most text is set in across the whole document; runs in
  // any other font count as emphasis.
  const bodyFont = dominant(perPage.flatMap((pg) => pg.items), (it) => it.font);
  for (const { items, width } of perPage) {
    for (const it of items) it.em = it.font !== bodyFont;
    const cols = columns === 2 ? splitColumns(items, width) : [items];
    for (const col of cols) blocks.push(...pageBlocks(col));
    blocks.push({ kind: "page" });
  }
  await doc.cleanup?.();

  const bodySize = dominant(blocks.filter((b) => b.kind === "line"), (b) => b.size, (b) => b.text.length) ?? 10;
  const raw = renderRaw(blocks, bodySize);
  return { markdown: normalise(blocks, bodySize), raw, pages: Math.min(to, doc.numPages) - from + 1, chars };
}

/* ------------------------------------------------------------------ geometry */

function dominant(list, key, weight = (x) => x.str?.length ?? 1) {
  const counts = new Map();
  for (const x of list) counts.set(key(x), (counts.get(key(x)) ?? 0) + weight(x));
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function splitColumns(items, width) {
  const mid = width / 2;
  return [items.filter((it) => it.x + it.w / 2 < mid), items.filter((it) => it.x + it.w / 2 >= mid)];
}

function toLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out = [];
  for (const it of sorted) {
    const last = out.at(-1);
    if (last && Math.abs(last.y - it.y) <= Math.max(2, it.size * 0.3)) last.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  for (const l of out) {
    l.items.sort((a, b) => a.x - b.x);
    l.size = Math.max(...l.items.map((i) => i.size));
  }
  return out;
}

/** Join runs into text, marking emphasised runs **like this**. */
function render(items, { emphasis = true } = {}) {
  let s = "";
  let em = false;
  let prevEnd = null;
  for (const it of items) {
    const gap = prevEnd === null ? 0 : it.x - prevEnd;
    const space = prevEnd !== null && gap > it.size * 0.12 && !/\s$/.test(s) && !/^\s/.test(it.str);
    const want = emphasis && it.em && /[A-Za-z]/.test(it.str);
    if (want && !em) { s += (space ? " " : "") + "**"; em = true; }
    else if (!want && em) { s = s.replace(/\s+$/, "") + "**" + (space || /^\w/.test(it.str) ? " " : ""); em = false; }
    else if (space) s += " ";
    s += it.str;
    prevEnd = it.x + it.w;
  }
  if (em) s = s.replace(/\s+$/, "") + "**";
  return s.replace(/\*\*(\s*)\*\*/g, "$1").replace(/\s+/g, " ").trim();
}

const DIE = /^d(\d+)$/i;

/** Lines and tables of one column of one page, top to bottom. */
function pageBlocks(items) {
  const lines = toLines(items);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const first = l.items[0];
    if (!DIE.test(first.str.trim())) {
      out.push({ kind: "line", size: l.size, text: render(l.items) });
      continue;
    }
    // A table: header "dN Question", then rows until the next header or bigger type.
    const die = first.str.trim().toLowerCase();
    const faces = Number(die.slice(1));
    const question = render(l.items.slice(1), { emphasis: false });
    const numX = first.x;
    let j = i + 1;
    while (j < lines.length && !DIE.test(lines[j].items[0].str.trim()) && lines[j].size <= l.size * 1.2) j++;
    // Rows stop after the last anchor's neighbourhood; later lines are ordinary text.
    const region = lines.slice(i + 1, j).flatMap((x) => x.items);
    const anchors = region
      .filter((it) => /^\d+$/.test(it.str.trim()) && Math.abs(it.x - numX) < 8 && Number(it.str) <= faces)
      .sort((a, b) => b.y - a.y);
    if (anchors.length < 2) { out.push({ kind: "line", size: l.size, text: render(l.items) }); continue; }
    const lastY = anchors.at(-1).y;
    const rowGap = (anchors[0].y - lastY) / Math.max(1, anchors.length - 1);
    const inTable = region.filter((it) => !anchors.includes(it) && it.y >= lastY - rowGap * 0.6);
    const after = lines.slice(i + 1, j).map((x) => ({ ...x, items: x.items.filter((it) => !anchors.includes(it) && !inTable.includes(it)) })).filter((x) => x.items.length);

    // Column starts: x where a run begins after a wide gap (or at line start), seen in 2+ rows.
    const starts = [];
    for (const ln of toLines(inTable)) {
      let prevEnd = null;
      for (const it of ln.items) {
        if (prevEnd === null || it.x - prevEnd > 14) starts.push(it.x);
        prevEnd = it.x + it.w;
      }
    }
    const clusters = [];
    for (const x of starts.sort((a, b) => a - b)) {
      const c = clusters.find((k) => Math.abs(k.x - x) < 8);
      if (c) c.n++; else clusters.push({ x, n: 1 });
    }
    const colX = clusters.filter((c) => c.n >= 2).map((c) => c.x).sort((a, b) => a - b);
    const colOf = (it) => Math.max(0, colX.filter((x) => x <= it.x + 2).length - 1);

    const rows = anchors.map((a) => ({ n: Number(a.str), y: a.y, cells: colX.map(() => []) }));
    for (const it of inTable) {
      const row = rows.reduce((best, r) => (Math.abs(r.y - it.y) < Math.abs(best.y - it.y) ? r : best));
      row.cells[colOf(it)].push(it);
    }
    out.push({
      kind: "table",
      die,
      question,
      rows: rows.map((r) => [r.n, ...r.cells.map((c) => joinEm(toLines(c).map((ln) => render(ln.items)).join(" ")))]),
    });
    for (const ln of after) out.push({ kind: "line", size: ln.size, text: render(ln.items) });
    i = j - 1;
  }
  return out;
}

/** Join an emphasis run broken across lines: "**Vial of** **Poison**" -> "**Vial of Poison**". */
const joinEm = (s) => s.replace(/\*\*\s+\*\*/g, " ").replace(/\s+/g, " ").trim();

/* ----------------------------------------------------------------- rendering */

function renderRaw(blocks, bodySize) {
  const out = [];
  for (const b of blocks) {
    if (b.kind === "page") out.push("");
    else if (b.kind === "line") out.push(b.size >= bodySize * 1.25 ? `## ${b.text.replace(/\*\*/g, "")}` : b.text);
    else out.push(...tableMd(b));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function tableMd(t) {
  const width = Math.max(...t.rows.map((r) => r.length));
  const head = width === 3 ? ["d6", "Label", "Result"] : width === 2 ? ["d6", "Result"] : ["d6", ...Array(width - 1).fill("Result")];
  head[0] = t.die;
  return [
    "",
    `## ${t.question} Roll 1${t.die}:`,
    "",
    `| ${head.map((h) => `**${h}**`).join(" | ")} |`,
    `| ${head.map(() => ":---").join(" | ")} |`,
    ...t.rows.map((r) => `| **${r[0]}** | ${r.slice(1).map((c) => c.replace(/\|/g, "/")).join(" | ")} |`),
    "",
  ];
}

/**
 * Rewrite blocks into the cairnrpg.com layout, one "# Name" per background. A
 * background starts at a heading that is followed by a "Starting Gear" line before
 * the next heading.
 */
export function normalise(blocks, bodySize) {
  const isHeading = (b) => b.kind === "line" && b.size >= bodySize * 1.25;
  const out = [];
  let mode = "front"; // front | desc | gear | names | body
  let desc = [];
  const flushDesc = () => { if (desc.length) out.push("", `> ${joinEm(desc.join(" "))}`, ""); desc = []; };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind === "page") continue;
    if (b.kind === "table") { flushDesc(); out.push(...tableMd(b)); mode = "body"; continue; }
    const text = b.text;
    const bare = text.replace(/\*\*/g, "").trim();
    if (isHeading(b)) {
      const next = blocks.slice(i + 1).find((x) => x.kind !== "page" && (isHeading(x) || /^starting gear$/i.test(x.text?.replace(/\*\*/g, "").trim() ?? "")));
      if (next && !isHeading(next)) { flushDesc(); out.push("", `# ${bare}`); mode = "desc"; continue; }
      out.push("", `<!-- ${bare} -->`);
      continue;
    }
    if (/^starting gear:?$/i.test(bare)) { flushDesc(); out.push("## Starting Gear", ""); mode = "gear"; continue; }
    const names = bare.match(/^names\s*:\s*(.*)$/i);
    if (names) { flushDesc(); out.push("", "## Names", "", names[1]); mode = "names"; continue; }
    if (mode === "desc") { desc.push(text); continue; }
    if (mode === "gear") {
      const bullet = text.match(/^\s*[•●▪◦‣\-*]\s*(.*)$/);
      if (bullet) out.push(`- ${bullet[1]}`);
      else if (out.at(-1)?.startsWith("- ")) out[out.length - 1] = joinEm(`${out.at(-1)} ${text}`);
      else out.push(text);
      continue;
    }
    if (mode === "names") { out[out.length - 1] += ` ${bare}`; continue; }
    out.push(text);
  }
  flushDesc();
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
