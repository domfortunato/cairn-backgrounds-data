// Text helpers shared by the importers and the seed script. Deterministic: they move
// and label words, they never write new ones.

/** Strip links to their text and tidy whitespace, keeping **bold** and _italic_. */
export function cleanMarkdown(s) {
  return String(s ?? "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Markdown (or simple HTML) to plain words. */
export function plain(s) {
  return cleanMarkdown(
    String(s ?? "")
      .replace(/<\/p>\s*<p>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(?<![\w*])[_*](?!\s)(.+?)(?<!\s)[_*](?![\w*])/g, "$1")
    .trim();
}

/** Normalise for comparison: plain words, straight quotes, single spaces, no dash variants. */
export function normalise(s) {
  return plain(s)
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/** Split on commas that are not inside parentheses. */
export function splitTopLevel(s, sep = ",") {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of String(s)) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

export const slugify = (s) =>
  plain(s)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const normDice = (d) => d.replace(/\s+/g, "").replace(/(^|\+)1d/g, "$1d");

/**
 * Read the keywords of one printed parenthetical, e.g. "3 uses, _petty_" or
 * "d10, bulky". Returns item fields; anything unrecognised is kept as a tag,
 * word for word.
 */
export function parseStatTokens(inner) {
  const out = {};
  for (const raw of splitTopLevel(inner)) {
    const tok = plain(raw).trim();
    const t = tok.toLowerCase();
    let m;
    if ((m = t.match(/^(\d+) uses?(?: remain(?:ing)?)?$/))) out.uses = Number(m[1]);
    else if ((m = t.match(/^(\d+) charges?$/))) { out.charges = Number(m[1]); out.maxCharges = Number(m[1]); }
    else if (t === "petty") out.petty = true;
    else if (t === "bulky") out.bulky = true;
    else if (t === "blast") out.blast = true;
    else if ((m = t.match(/^(\d*d\d+(?:\s*\+\s*\d*d\d+)*)(?: damage)?$/))) out.damage = normDice(m[1]);
    else if ((m = t.match(/^\+?(\d) armor$/))) out.armor = Number(m[1]);
    else if ((m = t.match(/^\+(\d+) stability$/))) out.stability = Number(m[1]);
    else if ((m = t.match(/^\+(\d+) (?:inventory )?slots?$/))) out.slots = Number(m[1]);
    else (out.tags ??= []).push(tok);
  }
  return out;
}

const RANDOM = [
  [/^scroll of random spellbook$/i, "scroll"],
  [/^random spellbook$/i, "spellbook"],
  [/^spellbook$/i, "spellbook"],
  [/^random (additional )?gear$/i, "gear"],
];

/**
 * One printed item, e.g. "Rations (3 uses)", "Gloves (_petty_)",
 * "Cart (+4 slots, bulky when pulled)". Returns { item } or { container } when the
 * text grants its own slots.
 */
export function parseItemText(text) {
  const t = cleanMarkdown(text);
  const m = t.match(/^(.*?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(.*)$/);
  let name = plain(m ? m[1] : t);
  const trailing = m ? plain(m[3]) : "";
  let stats = m ? parseStatTokens(m[2]) : {};
  let description;
  // "Spellbook (Thicket: A thicket of trees...)" names a spell and prints its text.
  const spellText = m && /^(spellbook|scroll)$/i.test(name) && cleanMarkdown(m[2]).match(/^([^:,]+):\s*(.+)$/);
  if (spellText) {
    name = `${name} (${plain(spellText[1])})`;
    description = spellText[2].trim();
    stats = {};
  } else if (m && Object.keys(stats).length === 1 && stats.tags
    && !stats.tags.some((t) => /\b(damage|str|dex|wil|hp|armor|slots?)\b/i.test(t))) {
    // A parenthetical with no stats in it ("Rope (25 ft)", "Simple Instrument (Pipes,
    // Lute, etc.)", "Spellbook (Charm)") is part of the name as printed.
    name = `${name} (${plain(m[2])})`;
    stats = {};
  }
  if (trailing) (stats.tags ??= []).push(trailing);

  if (stats.slots !== undefined) {
    const container = { name, slots: stats.slots, kind: containerKind(name) };
    const rest = [
      ...(stats.bulky ? ["bulky"] : []),
      ...(stats.tags ?? []),
    ];
    if (rest.length) container.description = rest.join(", ");
    return { container };
  }
  const item = { name };
  for (const [re, kind] of RANDOM) if (re.test(name)) item.random = kind;
  const spell = name.match(/^(?:spellbook|scroll)\s*\((.+)\)$/i) ?? name.match(/^(?:the\s+)?(.+?)\s+spellbook$/i);
  if (spell && !item.random) item.spell = spell[1];
  if (description) item.description = description;
  return { item: orderItem({ ...item, ...stats }) };
}

/** Field order for stable YAML. */
export function orderItem(x) {
  const out = {};
  for (const k of ["name", "random", "spell", "description", "damage", "armor", "bulky", "petty", "blast", "uses", "charges", "maxCharges", "quantity", "stability", "tags"]) {
    if (x[k] !== undefined && x[k] !== false && !(Array.isArray(x[k]) && !x[k].length)) out[k] = x[k];
  }
  return out;
}

export function containerKind(name) {
  const n = String(name).toLowerCase();
  if (/\b(cart|wagon|sled|sledge|boat|raft|carriage)\b/.test(n)) return "vehicle";
  if (/\b(horse|donkey|mule|pony|ox|camel|goat|steed)\b/.test(n)) return "mount";
  if (/\b(cat|dog|falcon|hawk|raven|crow|familiar|rat|ferret|owl)\b/.test(n)) return "pet";
  return "container";
}

/**
 * Find the printed stats for a named item inside option prose: the parenthetical
 * right after the item's name (bold or not), e.g. "**Long Sword** (d10, _bulky_)".
 * Returns parsed stat fields, or null when the prose gives none.
 */
export function statsFromProse(prose, itemName) {
  const text = cleanMarkdown(prose);
  const all = plain(itemName).replace(/\s*\(.*\)$/, "").split(/\s+/).map(escapeRe);
  // Try the full name, then shorter leading parts: the prose may print
  // "Western Yew (d6, bulky)" for the item named "Western Yew Bow".
  for (let n = all.length; n >= 1; n--) {
    const words = all.slice(0, n);
    if (n < all.length && words.join(" ").length < 4) break;
    const re = new RegExp(`(?:\\*\\*|_)?\\b${words.join("\\s+")}\\b(?:\\*\\*|_)?[^(.;,*]{0,40}?\\(([^()]+)\\)`, "i");
    const m = text.match(re);
    if (!m) continue;
    const stats = parseStatTokens(m[1]);
    // A parenthetical of nothing but free words (e.g. "(and don't ask)") is not stats.
    if (Object.keys(stats).some((k) => k !== "tags")) return stats;
  }
  return null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
