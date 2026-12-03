// Parse Liminal Horror background lists from extracted PDF text (tools/import/pdf.mjs).
// Deterministic: it splits and labels the printed words, it never writes new ones.
//
// Reads whichever of these the text contains:
//  - SRD v3.0 "BACKGROUNDS": numbered lines "1. **Factory Worker:** Industrial apron (+1 Armor), ...".
//  - SRD v3.0 "ARCHETYPES": numbered paragraphs ending in "Take: item, item, A Fallout."
//  - SRD v3.0 "FUNNEL BACKGROUNDS": a d20 table "| **1** | Actor | Portable Charging Brick, ... |".
//  - Legacy Edition "BACKGROUND [roll d20 or choose]": a grid of names only, which becomes a
//    roll table rather than background records.
import { plain, splitTopLevel, slugify, parseItemText } from "../lib/text.mjs";

/** The text between an HTML-comment section marker and the next marker. */
function section(md, name) {
  const start = md.indexOf(`<!-- ${name} -->`);
  if (start < 0) return null;
  const from = start + name.length + 9;
  const next = md.indexOf("<!--", from);
  return md.slice(from, next < 0 ? undefined : next);
}

/**
 * Numbered entries ("12. ...") with their wrapped continuation lines joined. A line that
 * ends in a hyphen joins the next without a space ("non-" + "lethal").
 */
function numbered(text) {
  const out = [];
  for (const raw of text.split("\n")) {
    const line = plain(raw).trim();
    if (!line) continue;
    const m = line.match(/^(\d+)\.\s+(.*)$/);
    if (m) out.push({ roll: Number(m[1]), text: m[2] });
    else if (out.length) {
      const last = out.at(-1);
      last.text = last.text.endsWith("-") ? last.text + line : `${last.text} ${line}`;
    }
  }
  return out;
}

/** "Lunchbox, comprehensive road map, taser (d6, non-lethal)." -> items. */
function itemList(text, todos, where) {
  const items = [];
  const grants = [];
  for (const part of splitTopLevel(text.trim().replace(/\.$/, ""))) {
    const t = part.trim().replace(/\.$/, "");
    if (!t) continue; // a trailing comma, as printed after Teacher's list
    // "A Fallout", "A Resonant Artifact", "two Rituals": game terms, not items.
    if (/^(?:[Aa]n?|[Oo]ne|[Tt]wo|[Tt]hree|[Ff]our)\s+[A-Z]/.test(t)) { grants.push(t); continue; }
    const { item, container } = parseItemText(t);
    if (container) todos.push(`${where}: "${t}" was read as a container; check it`);
    items.push(item ?? { name: container.name });
  }
  return { items, grants };
}

function backgrounds(md, todos) {
  const text = section(md, "BACKGROUNDS");
  if (!text) return [];
  return numbered(text).map(({ roll, text: t }) => {
    const m = t.match(/^([^:]+):\s*(.*)$/);
    if (!m) { todos.push(`background ${roll}: no "Name:" found in "${t}"`); return null; }
    const name = m[1].trim();
    const { items, grants } = itemList(m[2], todos, `background ${roll} ${name}`);
    if (grants.length) todos.push(`background ${roll} ${name}: unexpected non-item ${JSON.stringify(grants)}`);
    return { id: slugify(name), name, type: "background", roll, items };
  }).filter(Boolean);
}

function archetypes(md, todos) {
  const text = section(md, "ARCHETYPES");
  if (!text) return [];
  return numbered(text).map(({ roll, text: t }) => {
    const m = t.match(/^([^:]+):\s*(.*?)\s*Take:\s*(.*)$/);
    if (!m) { todos.push(`archetype ${roll}: no "Name: ... Take: ..." found`); return null; }
    const name = m[1].trim();
    const { items, grants } = itemList(m[3], todos, `archetype ${roll} ${name}`);
    return { id: slugify(name), name, type: "archetype", roll, description: m[2].trim(), items, ...(grants.length ? { grants } : {}) };
  }).filter(Boolean);
}

function funnel(md, todos) {
  const text = section(md, "FUNNEL BACKGROUNDS");
  if (!text) return [];
  const out = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\|\s*\*\*(\d+)\*\*\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/);
    if (!m) continue;
    const name = plain(m[2]).trim();
    const where = `funnel ${m[1]} ${name}`;
    const { items, grants } = itemList(plain(m[3]), todos, where);
    if (grants.length) todos.push(`${where}: unexpected non-item ${JSON.stringify(grants)}`);
    out.push({ id: `funnel-${slugify(name)}`, name, type: "funnel", roll: Number(m[1]), items });
  }
  return out;
}

/**
 * The Legacy Edition's names-only grid:
 *   1 Journalist 6 Academic 11 Old Money 16 Gig-Worker
 *   Private
 *   3 8 Athlete 13 Skater 18 Social Work
 *   Investigator
 * A number with no name takes the orphan words printed above and below it.
 */
function legacyGrid(md, todos) {
  const at = md.indexOf("BACKGROUND [roll d20 or choose]");
  if (at < 0) return [];
  const lines = md.slice(at).split("\n").slice(1);
  const names = new Map();
  let orphan = [];
  let waiting = null; // a roll still missing its name
  for (const raw of lines) {
    const line = plain(raw).trim();
    if (!line || line.startsWith("<!--")) break;
    if (!/^\d/.test(line)) {
      if (waiting !== null) { names.set(waiting, `${names.get(waiting) ?? ""} ${line}`.trim()); waiting = null; }
      else orphan.push(line);
      continue;
    }
    if (/^\d+$/.test(line)) break; // the page number under the grid
    for (const m of line.matchAll(/(\d+)\s+((?:(?!\d+\s)\S+\s?)*)/g)) {
      const roll = Number(m[1]);
      const name = m[2].trim();
      if (name) names.set(roll, name);
      else { names.set(roll, orphan.join(" ")); orphan = []; waiting = roll; }
    }
  }
  const results = [...names.entries()].sort(([a], [b]) => a - b).map(([n, text]) => ({ range: [n, n], text }));
  if (results.length !== 20) todos.push(`legacy background grid: read ${results.length} names, expected 20`);
  return [{ id: "legacy-background", name: "Background", die: "d20", results }];
}

/** @returns {{ backgrounds: object[], tables: object[], todos: string[] }} */
export function parseLiminalHorror(markdown) {
  const todos = [];
  const md = markdown.replace(/\r\n/g, "\n");
  return {
    backgrounds: [...backgrounds(md, todos), ...archetypes(md, todos), ...funnel(md, todos)],
    tables: legacyGrid(md, todos),
    todos,
  };
}
