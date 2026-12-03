// Parse one Cairn 2e background written in the cairnrpg.com markdown layout (or the
// markdown that pdf.mjs extracts from a PDF):
//
//   # Name
//   > flavour text
//   ## Names            comma list
//   ## Starting Gear    bullet list, "3d6 Gold Pieces" included
//   ## <Question> Roll 1d6:   a table of 2 columns (roll | text) or 3 (roll | item | text)
//
// Output is a draft record without licence or attribution, plus `todos`: things a
// human must decide (a bold word that may or may not be an item, for instance).
import { cleanMarkdown, plain, parseItemText, parseStatTokens, orderItem, splitTopLevel } from "../lib/text.mjs";

export function mdTableRows(block) {
  return String(block)
    .split("\n")
    .filter((l) => l.trim().startsWith("|"))
    .map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()))
    .map((cells) => { while (cells.length > 1 && cells.at(-1) === "") cells.pop(); return cells; })
    .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c) || c === ""))
    .filter((cells) => cells.some((c) => c !== ""));
}

/** Split markdown into "## " sections: { heading: body }. */
export function sections(body, level = 2) {
  const out = {};
  const marker = new RegExp(`^${"#".repeat(level)} `, "m");
  for (const p of body.split(marker).slice(1)) {
    const nl = p.indexOf("\n");
    out[(nl < 0 ? p : p.slice(0, nl)).trim()] = nl < 0 ? "" : p.slice(nl + 1);
  }
  return out;
}

const isHeaderRow = (cells) => /^d\d+$/i.test(plain(cells[0] ?? ""));

/** Bullet list items, joining a wrapped item's continuation lines. */
export function bulletItems(block) {
  const out = [];
  for (const l of String(block).split("\n")) {
    if (/^\s*[-*]\s/.test(l)) out.push(l);
    else if (l.trim() && out.length && !/^\s*(#|\|)/.test(l)) out[out.length - 1] += " " + l.trim();
    else if (!l.trim() && out.length) out.push("");
  }
  return out.filter(Boolean);
}

export function parse2e(markdown) {
  const todos = [];
  const body = String(markdown).replace(/^﻿?---[\s\S]*?\n---\r?\n/, "").replace(/\r\n/g, "\n");
  const name = plain(body.match(/^#\s+(.+)$/m)?.[1] ?? "");
  if (!name) todos.push("no '# Name' heading found");
  const quote = body.match(/^>\s?(.*(?:\n>.*)*)/m)?.[1] ?? "";
  const description = cleanMarkdown(quote.replace(/\n>\s?/g, " "));
  if (!description) todos.push("no '>' flavour text found");

  const secs = sections(body);
  const namesKey = Object.keys(secs).find((k) => /^names\b/i.test(k));
  const gearKey = Object.keys(secs).find((k) => /^starting gear\b/i.test(k));

  const names = splitTopLevel(plain(secs[namesKey] ?? "")).map((n) => n.replace(/\.$/, ""));
  if (!names.length) todos.push("no names found");

  let startingGold;
  const startingGear = [];
  const containers = [];
  for (const line of bulletItems(secs[gearKey] ?? "")) {
    const text = cleanMarkdown(line.replace(/^\s*[-*]\s+/, ""));
    const gold = plain(text).match(/^(\d*d\d+)\s+gold(?: pieces)?$/i);
    if (gold) { startingGold = gold[1]; continue; }
    if (/\(see table\)/i.test(text)) { todos.push(`starting gear "${plain(text)}" points at a table; left out`); continue; }
    const r = parseItemText(text);
    if (r.container) containers.push(r.container);
    else startingGear.push(r.item);
  }
  if (!startingGold) todos.push("no 'Nd6 Gold Pieces' line; startingGold needs setting");

  const tables = [];
  for (const [heading, block] of Object.entries(secs)) {
    if (heading === namesKey || heading === gearKey || !/^\s*\|/m.test(block)) continue;
    const dieMatch = heading.match(/Roll\s+1?(d\d+):?\s*$/i);
    const question = cleanMarkdown(heading.replace(/\s*Roll\s+1?d\d+:?\s*$/i, ""));
    const all = mdTableRows(block);
    const header = all.find(isHeaderRow)?.map((c) => plain(c).toLowerCase()) ?? [];
    const rows = all.filter((c) => !isHeaderRow(c));
    // What the middle column of a 3-column table holds, from its header.
    const middle = /item/.test(header[1] ?? "") ? "item"
      : /mount|companion|pet|beast|steed/.test(header[1] ?? "") ? "container" : "label";
    const options = rows.map((cells, i) => optionFrom(cells, i, question, todos, middle));
    const die = dieMatch ? dieMatch[1].toLowerCase() : `d${options.length}`;
    tables.push({ question, die, options });
  }
  if (!tables.length) todos.push("no question tables found");

  const record = { name, description, names, startingGold: startingGold ?? "3d6", startingGear };
  if (containers.length) record.containers = containers;
  record.tables = tables;
  return { record, todos };
}

function firstStats(text) {
  for (const m of cleanMarkdown(text).matchAll(/\(([^()]+)\)/g)) {
    const s = parseStatTokens(m[1]);
    if (Object.keys(s).some((k) => k !== "tags")) { delete s.tags; return s; }
  }
  return null;
}

function optionFrom(cells, i, question, todos, middle = "item") {
  const three = cells.length >= 3;
  const itemCell = three ? cleanMarkdown(cells[1]) : null;
  const text = cleanMarkdown(cells[cells.length - 1]);
  const description = itemCell ? `${itemCell}: ${text}` : text;
  const option = { description };

  const items = [];
  const seen = new Set();
  if (itemCell && middle === "container") {
    const name = plain(itemCell);
    const slots = plain(text).match(/\+(\d+) slots?/i);
    (option.containers ??= []).push({ name, slots: slots ? Number(slots[1]) : 0, kind: "mount" });
    if (!slots) todos.push(`"${question}" option ${i + 1}: ${name} has no "+N slots"`);
    seen.add(name.toLowerCase());
  } else if (itemCell && middle === "item") {
    // 3-column item tables: the middle cell IS the item; its stats are the first
    // parenthetical in the prose that holds any ("explode at low heat (d8, _blast_)").
    const name = plain(itemCell);
    const stats = firstStats(text) ?? {};
    const uses = plain(text).match(/(\d+) uses?\b/i);
    if (uses && stats.uses === undefined) stats.uses = Number(uses[1]);
    const charges = plain(text).match(/(\d+) charges?\b/i);
    if (charges && stats.charges === undefined) { stats.charges = Number(charges[1]); stats.maxCharges = Number(charges[1]); }
    delete stats.slots;
    items.push(orderItem({ name, ...stats }));
    seen.add(name.toLowerCase());
  }
  // Bold words followed by stats are items; bold words without stats need a human.
  for (const m of text.matchAll(/\*\*([^*]+)\*\*\s*(\(([^()]+)\))?/g)) {
    const name = m[1].trim();
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    if (m[3]) {
      const r = parseItemText(`${name} (${m[3]})`);
      if (r.container) (option.containers ??= []).push(r.container);
      else if (Object.keys(r.item).length > 1) items.push(r.item);
      else todos.push(`"${question}" option ${i + 1}: is **${name}** (${m[3]}) an item?`);
    } else {
      todos.push(`"${question}" option ${i + 1}: is **${name}** an item? (no stats printed)`);
    }
  }
  if (items.length) option.items = items;

  const p = plain(text);
  const budget = p.match(/(\d+)\s*gp worth of (?:items|gear) from the gear/i);
  const bonus = p.match(/(?:take|gain|start with)? ?(?:an extra|an additional|\+)\s*(\d+)\s*gp/i);
  if (budget) option.gearBudget = Number(budget[1]);
  else if (bonus) option.bonusGold = Number(bonus[1]);
  return option;
}
