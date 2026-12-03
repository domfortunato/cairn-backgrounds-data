// Parse Glowburn and Radscars birth augurs and archetypes from OCR text (tools/import/ocr.mjs).
// Deterministic: it splits and labels Tesseract's words, it never writes new ones. OCR
// errors pass straight through, so every record carries a TODO to proofread it against
// its page. Italics (which mark petty items) are invisible to OCR, so birth augurs and
// archetypes carry a TODO to set petty by hand.
//
// Layout read:
//   Birth Augur List ... "1 HP" / "1. Nuclear Winter: item, item (1d8)" ... up to "Starting Equipment"
//   Archetype: a short name line, a tagline, "Starting Gear" + one line of items,
//   optional "Appearance" + an instruction + rows "1-2 Skin: Roll 1d6 (1) ...",
//   "Starting Abilities" + bullets (»», ››), then "Choose one additional starting ability..."
//   + bullets "Name - text". Archetypes end at the "Combat" chapter (its heading, or its
//   first sentence when OCR drops the heading).
import { splitTopLevel, slugify, parseItemText } from "../lib/text.mjs";

const PAGE = /^<!-- page (\d+) -->$/;
const BULLET = /^(?:»+|›+|>>|»)\s*/;
/** OCR's reading of the ‡ separator between archetypes, or other stray marks. */
const isSeparator = (l) => /^[^A-Za-z0-9]{1,3}$/.test(l) || /^[a-z]$/.test(l);

/** Lines with their page numbers, page markers removed. */
function lines(text) {
  const out = [];
  let page = null;
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const l = raw.trim();
    const m = l.match(PAGE);
    if (m) { page = Number(m[1]); continue; }
    out.push({ text: l, page });
  }
  return out;
}

/** Join wrapped lines: a trailing hyphen joins without a space ("invent-" + "ory"). */
const join = (parts) => parts.reduce((acc, p) => (!acc ? p : acc.endsWith("-") ? acc + p : `${acc} ${p}`), "");

function itemsOf(text, where, todos) {
  const items = [];
  const containers = [];
  for (const part of splitTopLevel(text.trim().replace(/\.$/, ""))) {
    const t = part.trim();
    if (!t) continue;
    const { item, container } = parseItemText(t);
    if (container) containers.push(container);
    else items.push(item);
    if (item?.tags?.some((x) => /^and\b/.test(x))) todos.push(`${where}: "${t}" has words after its stats; check the item name`);
  }
  return { items, containers };
}

function birthAugurs(all) {
  const start = all.findIndex((l) => /^Birth Augur List$/i.test(l.text));
  if (start < 0) return [];
  const end = all.findIndex((l, i) => i > start && /^Starting Equipment$/i.test(l.text));
  const out = [];
  let hp = null;
  let cur = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  for (const { text: l, page } of all.slice(start + 1, end < 0 ? undefined : end)) {
    if (!l || isSeparator(l)) continue;
    const h = l.match(/^(\d)\s*HP$/);
    if (h) { flush(); hp = Number(h[1]); continue; }
    const e = l.match(/^(\d)[.,]\s+(.*)$/);
    if (e && hp) { flush(); cur = { hp, roll: Number(e[1]), parts: [e[2]], page }; continue; }
    if (cur) cur.parts.push(l);
  }
  flush();
  return out.map(({ hp: h, roll, parts, page }) => {
    const todos = [`Proofread against page ${page} of the PDF (OCR text).`, "Petty items are printed in italics, which OCR cannot see: add petty: true to each italic item."];
    const text = join(parts);
    const m = text.match(/^([^:]+):\s*(.*)$/);
    if (!m) return { record: { id: slugify(text).slice(0, 40), name: text, type: "birth-augur", hp: h, roll, items: [{ name: "TODO" }] }, todos: [...todos, `no "Name:" found in "${text}"`] };
    const name = m[1].trim();
    const { items, containers } = itemsOf(m[2], `${h} HP ${roll} ${name}`, todos);
    return { record: { id: slugify(name), name, type: "birth-augur", hp: h, roll, items, ...(containers.length ? { containers } : {}) }, todos };
  });
}

function archetypes(all) {
  const start = all.findIndex((l) => /^Next, choose an Archetyp/i.test(l.text));
  if (start < 0) return { backgrounds: [], tables: [] };
  // The Combat chapter ends the archetypes. Tesseract (psm 6) drops its large heading, so
  // the chapter's first sentence marks the end too.
  let end = all.findIndex((l, i) => i > start && (/^Combat$/.test(l.text) || /^Fighting isn.t the only way/.test(l.text)));
  if (end < 0) end = all.length;
  const block = all.slice(start, end).filter((l) => l.text && !isSeparator(l.text));

  // An archetype starts at the short name line just above its tagline, which sits just
  // above "Starting Gear".
  const gearAt = block.map((l, i) => (/^Starting Gear$/i.test(l.text) ? i : -1)).filter((i) => i >= 0);
  const starts = gearAt.map((g) => {
    let i = g - 1;
    while (i > 0 && !(block[i].text.split(/\s+/).length <= 3 && !/[.,;:]/.test(block[i].text))) i--;
    return i;
  });

  const backgrounds = [];
  const tables = [];
  starts.forEach((s, k) => {
    const chunk = block.slice(s, k + 1 < starts.length ? starts[k + 1] : undefined);
    const name = chunk[0].text;
    const id = slugify(name);
    const page = chunk[0].page;
    const todos = [`Proofread against page ${page} of the PDF (OCR text).`, "Petty items are printed in italics, which OCR cannot see: add petty: true to each italic starting item."];
    const at = (re) => chunk.findIndex((l) => re.test(l.text));
    const gear = at(/^Starting Gear$/i);
    const appearance = at(/^Appearance$/i);
    const abilities = at(/^Starting Abilities$/i);
    const choose = at(/^Choose one additional starting ability/i);
    const sectionEnd = (from) => [gear, appearance, abilities, choose, chunk.length].filter((x) => x > from).sort((a, b) => a - b)[0];

    const description = join(chunk.slice(1, gear).map((l) => l.text));
    const { items, containers } = itemsOf(join(chunk.slice(gear + 1, sectionEnd(gear)).map((l) => l.text)), name, todos);

    const bullets = (from, to) => {
      const out = [];
      for (const { text: l } of chunk.slice(from, to)) {
        if (BULLET.test(l)) out.push([l.replace(BULLET, "")]);
        else if (out.length) out.at(-1).push(l);
      }
      return out.map(join);
    };
    const record = { id, name, type: "archetype", description, items, ...(containers.length ? { containers } : {}) };
    if (abilities >= 0) record.abilities = bullets(abilities + 1, sectionEnd(abilities));
    if (choose >= 0) {
      const firstBullet = chunk.findIndex((l, i) => i > choose && BULLET.test(l.text));
      const instruction = join(chunk.slice(choose, firstBullet < 0 ? chunk.length : firstBullet).map((l) => l.text));
      const options = bullets(choose + 1, chunk.length).map((b) => {
        const m = b.match(/^(.+?)\s+[-–—]\s+(.*)$/);
        if (!m) todos.push(`ability option without "Name - text": "${b.slice(0, 60)}"`);
        return m ? { name: m[1].trim(), text: m[2].trim() } : { name: "TODO", text: b };
      });
      record.abilityChoice = { instruction, options };
    }
    if (appearance >= 0) {
      const rows = [];
      const intro = [];
      for (const { text: l } of chunk.slice(appearance + 1, sectionEnd(appearance))) {
        const r = l.match(/^(\d+)\s*-\s*(\d+)\s+(.*)$/);
        if (r) rows.push({ range: [Number(r[1]), Number(r[2])], parts: [r[3]] });
        else if (rows.length) rows.at(-1).parts.push(l);
        else intro.push(l);
      }
      const description2 = join(intro);
      const die = description2.match(/Roll an? (d\d+)/i)?.[1] ?? "d20";
      const tableId = `${id}-appearance`;
      tables.push({
        record: { id: tableId, name: `Appearance (${name})`, die, ...(description2 ? { description: description2 } : {}), results: rows.map((r) => ({ range: r.range, text: join(r.parts) })) },
        todos: [`Proofread against page ${page} of the PDF (OCR text).`],
      });
      record.appearanceTable = tableId;
    }
    backgrounds.push({ record, todos });
  });
  return { backgrounds, tables };
}

/** @returns {{ backgrounds: {record, todos}[], tables: {record, todos}[] }} */
export function parseGlowburn(text) {
  const all = lines(text);
  const a = archetypes(all);
  return { backgrounds: [...birthAugurs(all), ...a.backgrounds], tables: a.tables };
}
