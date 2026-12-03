// Parse the Cairn Barebones character-creation layout:
//   ## Background          | d100 | **Name**: item, item, item |
//   ### Armor & Weapon     "All PCs start with the following gear:" bullet list
//   #### Armor (d6) / #### Weapons (d6) / #### Additional Gear (d100)   roll tables
// Output: draft backgrounds, tables and the common starting kit. No licence or
// attribution; the caller adds those.
import { cleanMarkdown, plain, parseItemText, splitTopLevel, slugify } from "../lib/text.mjs";
import { mdTableRows } from "./parse-2e.mjs";

export function parseBarebones(markdown, { tablePrefix = "barebones" } = {}) {
  const todos = [];
  const body = String(markdown).replace(/^﻿?---[\s\S]*?\n---\r?\n/, "").replace(/\r\n/g, "\n");

  // Backgrounds: the d100 table under a "Background" heading.
  const bgBlock = blockAfter(body, /^#{2,4}\s+Backgrounds?\s*$/im);
  const backgrounds = [];
  for (const cells of mdTableRows(bgBlock)) {
    const roll = Number(plain(cells[0]));
    if (!Number.isInteger(roll)) continue;
    const m = cleanMarkdown(cells[1]).match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/) ?? cleanMarkdown(cells[1]).match(/^([^:]+):\s*(.*)$/);
    if (!m) { todos.push(`background row ${roll}: cannot read "${cells[1]}"`); continue; }
    const name = plain(m[1]).replace(/:$/, "");
    const items = [];
    const containers = [];
    for (const t of splitTopLevel(fixGlued(m[2]))) {
      const r = parseItemText(t);
      if (r.container) containers.push(r.container);
      else items.push(r.item);
    }
    backgrounds.push({ id: slugify(name), name, roll, items, ...(containers.length ? { containers } : {}) });
  }

  // Common kit.
  const kitBlock = body.match(/start with the following gear:\s*\n((?:\s*[-*].*\n?)+)/i)?.[1] ?? "";
  let startingGold;
  const commonItems = [];
  for (const line of kitBlock.split("\n").filter((l) => /^\s*[-*]\s/.test(l))) {
    const text = cleanMarkdown(line.replace(/^\s*[-*]\s+/, ""));
    const gold = plain(text).match(/^(\d*d\d+)\s+gold(?: pieces)?$/i);
    if (gold) startingGold = gold[1];
    else commonItems.push(parseItemText(text).item);
  }

  // Roll tables: every "#### Title (dN)" or "#### Title" followed by a table.
  const tables = [];
  const headingRe = /^#{3,4}\s+(.+?)\s*$/gm;
  const heads = [...body.matchAll(headingRe)];
  for (let i = 0; i < heads.length; i++) {
    const title = heads[i][1];
    if (/^(armor & weapon|names|traits|background)/i.test(title)) continue;
    const block = body.slice(heads[i].index + heads[i][0].length, heads[i + 1]?.index ?? body.length);
    const rows = mdTableRows(block);
    if (!rows.length) continue;
    const header = rows[0].map((c) => plain(c).toLowerCase());
    if (!/^d\d+$/.test(header[0] ?? "")) continue;
    if (header.length !== 2) continue; // name and trait tables have several columns
    const die = header[0];
    const name = plain(title).replace(/\s*\(d\d+\)\s*$/i, "");
    const id = `${tablePrefix}-${slugify(name)}`;
    const results = rows.slice(1).map((cells) => resultFrom(cells, id, todos, tablePrefix)).filter(Boolean);
    tables.push({ id, name, die, results });
  }
  if (backgrounds.length === 0) todos.push("no Background d100 table found");
  return { backgrounds, tables, commonGear: { startingGold, items: commonItems }, todos };
}

function resultFrom(cells, tableId, todos, prefix) {
  const r = plain(cells[0]).match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
  if (!r) return null;
  const range = [Number(r[1]), Number(r[2] ?? r[1])];
  const raw = cleanMarkdown(cells[1]);
  const anchor = cells[1].match(/\]\(#([a-z0-9-]+)\)/i)?.[1];
  const out = { range };
  if (/^none\b/i.test(plain(raw)) || splitTopLevel(raw).length > 1) {
    // Not a single item: a choice of several, or an instruction. Kept as printed.
    out.text = raw;
  } else {
    const p = parseItemText(raw);
    if (p.container) out.container = p.container;
    else out.item = p.item;
  }
  if (anchor) out.table = `${prefix}-${anchor}`;
  return out;
}

/** "Spellbook(_petty_)" -> "Spellbook (_petty_)" once links are gone. */
const fixGlued = (s) => cleanMarkdown(s).replace(/(\w)\(/g, "$1 (");

function blockAfter(body, headingRe) {
  const m = body.match(headingRe);
  if (!m) return "";
  const rest = body.slice(m.index + m[0].length);
  const next = rest.search(/^#{1,4}\s/m);
  return next < 0 ? rest : rest.slice(0, next);
}
