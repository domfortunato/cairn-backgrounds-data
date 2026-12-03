#!/usr/bin/env node
/**
 * Seed the database from published Cairn text plus Air Bladder's structured data.
 *
 *   node tools/seed/from-air-bladder.mjs <air-bladder-root> [--upstream <dir>] [--bfc-pdf <file>] [--dry]
 *
 * WHERE EACH PART COMES FROM
 *   Cairn 2e (20)      TEXT from yochaigal/cairn second-edition/backgrounds/*.md
 *                      (description, names, starting gear, questions, option prose), kept as markdown.
 *                      STRUCTURE from Air Bladder src/packs/backgrounds-2e: which items, containers
 *                      and bonus gold each option grants, matched by position, as Air Bladder's own
 *                      importer does. Item stats come from the printed parenthetical in the prose;
 *                      only when the prose prints none are Air Bladder's gear packs consulted.
 *   Backgrounds for    TEXT from Gordon McCormick's PDF (--bfc-pdf), extracted by tools/import/pdf.mjs.
 *   Cairn (7)          STRUCTURE from Air Bladder src/packs/backgrounds-custom, matched by position.
 *   Barebones (100     yochaigal/cairn barebones/rules/barebones-character-creation.md, parsed by
 *   + 3 tables)        tools/import/parse-barebones.mjs. Air Bladder is only a cross-check here.
 *
 * WHAT IS NOT TAKEN FROM AIR BLADDER
 *   Its item flavour text (the maintainer's own writing, not Cairn's), its archetypes, its
 *   bondsTable, ids, flags, its Barebones "weapon tier" sub-tables (an Air Bladder
 *   construction), and its text corrections and house rulings (e.g. Hexenbane's short sword
 *   d8 -> d6). The database keeps the published wording.
 *
 * Writes backgrounds/ and tables/. Prints a report of every decision it could not make
 * from the published text alone.
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ROOT } from "../lib/repo.mjs";
import { attribute, writeRecord } from "../lib/records.mjs";
import { plain, slugify, statsFromProse, orderItem, containerKind, normalise, parseItemText } from "../lib/text.mjs";
import { parse2e } from "../import/parse-2e.mjs";
import { parseBarebones } from "../import/parse-barebones.mjs";
import { importFile } from "../import/extract.mjs";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const upIdx = args.indexOf("--upstream");
const upstreamDir = upIdx >= 0 ? path.resolve(args[upIdx + 1]) : null;
const pdfIdx = args.indexOf("--bfc-pdf");
const bfcPdf = pdfIdx >= 0 ? path.resolve(args[pdfIdx + 1]) : null;
const abRoot = args.find((a, i) => !a.startsWith("--") && !["--upstream", "--bfc-pdf"].includes(args[i - 1]));
if (!abRoot) {
  console.error("usage: from-air-bladder.mjs <air-bladder-root> [--upstream <dir>] [--bfc-pdf <file>] [--dry]");
  process.exit(2);
}
const PACKS = path.join(path.resolve(abRoot), "src", "packs");
const RAW = "https://raw.githubusercontent.com/yochaigal/cairn/main";
const report = [];
const note = (who, msg) => report.push(`${who}: ${msg}`);

const source = (id) => YAML.parse(fs.readFileSync(path.join(ROOT, "sources", `${id}.yml`), "utf8"));
const readPack = (name) =>
  fs.readdirSync(path.join(PACKS, name)).filter((f) => f.endsWith(".yml")).sort()
    .map((f) => YAML.parse(fs.readFileSync(path.join(PACKS, name, f), "utf8")));

async function upstream(relPath) {
  if (upstreamDir) return fs.readFileSync(path.join(upstreamDir, relPath), "utf8");
  const res = await fetch(`${RAW}/${relPath}`);
  if (!res.ok) throw new Error(`fetch ${relPath}: HTTP ${res.status}`);
  return res.text();
}

/* ---------------------------------------------------- Air Bladder gear stats */

// Mirrors CANONICAL_GEAR_PACKS / GEAR_ALIASES in air-bladder/module/gear.js.
const GEAR_PACKS = ["expeditionary-gear", "tools", "trinkets", "weapons", "armor", "market-goods", "background-items"];
const ALIASES = new Map([
  ["lockpick", "Lockpicks"], ["hand drill", "Hand-Drill"], ["torches", "Torch"], ["rope (25ft)", "Rope"],
  ["chain (10ft)", "Chain, 10ft"], ["chains (10ft)", "Chain, 10ft"], ["chains", "Chain, 10ft"], ["chain", "Chain, 10ft"],
  ["pole (10ft)", "Pole, 10ft"], ["pole", "Pole, 10ft"], ["plate", "Plate Mail"],
  ["simple instrument (pipes, lute, etc.)", "Simple Instruments (Pipes, Lute, etc.)"],
  ["boltcutters", "Bolt Cutters"], ["tent (fits 2)", "Tent"],
]);
const gearIndex = new Map();
for (const pack of GEAR_PACKS) {
  for (const doc of readPack(pack)) {
    const k = doc.name.toLowerCase();
    if (!gearIndex.has(k)) gearIndex.set(k, doc);
  }
}
function packStats(name) {
  const key = (ALIASES.get(name.toLowerCase()) ?? name).toLowerCase();
  const doc = gearIndex.get(key);
  if (!doc) return null;
  const s = doc.system ?? {};
  const out = {};
  const dmg = String(s.damageFormula ?? "").replace(/(^|\+)1d/g, "$1d").replace(/\s+/g, "");
  if (dmg) out.damage = dmg;
  if (s.armor > 0) out.armor = s.armor;
  if (s.bulky) out.bulky = true;
  if (s.blast) out.blast = true;
  if (s.weightless) out.petty = true;
  if (s.uses?.max > 0) out.uses = s.uses.max;
  return out;
}

/** An item granted by Air Bladder `ref`, with stats from the printed prose first. */
function buildItem(ref, prose, who, parsedItems = [], soleItem = false) {
  const name = ref.name;
  const parsed = parsedItems.find((i) => i.name.toLowerCase() === name.toLowerCase());
  let stats = parsed ? { ...parsed } : statsFromProse(prose ?? "", name);
  if (stats) { delete stats.name; delete stats.slots; delete stats.tags; delete stats.description; }
  if ((!stats || !Object.keys(stats).length) && soleItem) {
    // "**Torch Fungus**. When crushed, it creates a cold blue light... 2 uses."
    const p = plain(prose ?? "");
    const uses = p.match(/\b(\d+) uses?\b/i);
    const charges = p.match(/\b(\d+) charges?\b/i);
    if (uses || charges) stats = { ...(uses ? { uses: Number(uses[1]) } : {}), ...(charges ? { charges: Number(charges[1]), maxCharges: Number(charges[1]) } : {}) };
  }
  if (!stats || !Object.keys(stats).length) {
    const fromPack = packStats(name);
    if (fromPack && Object.keys(fromPack).length) {
      stats = fromPack;
      note(who, `"${name}": no stats printed; took ${JSON.stringify(fromPack)} from Air Bladder's gear packs`);
    } else stats = {};
  }
  if (ref.uses) stats.uses = ref.uses;
  if (ref.quantity > 1) stats.quantity = ref.quantity;
  const item = { name, ...stats };
  const spell = name.match(/^(?:spellbook|scroll)\s*\((.+)\)$/i);
  if (spell) item.spell = spell[1];
  if (/^scroll\s*\(/i.test(name)) item.petty = true;
  return orderItem(item);
}

const buildContainer = (c) => ({ name: c.name, slots: c.slots ?? 0, kind: c.slots ? containerKind(c.name) : "pet" });

/* ---------------------------------- printed text + Air Bladder's structure */

/**
 * One 2e record: every word from the printed source (\`up\`, parsed by parse-2e.mjs),
 * and Air Bladder's \`system\` only for which items, containers and bonus gold each
 * option grants, matched by position.
 */
function merge(up, s, who, id) {
  // Starting gear: the printed list. Air Bladder's names are a cross-check only.
  const printed = new Set(up.startingGear.map((g) => g.name.toLowerCase()));
  for (const g of s.startingGear) {
    const n = g.name.toLowerCase();
    if (!printed.has(n) && !printed.has((parseItemText(g.name).item?.name ?? "").toLowerCase())) {
      note(who, `Air Bladder starting gear "${g.name}" is not printed as such (printed list kept)`);
    }
  }
  const containers = [...(up.containers ?? [])];
  for (const c of s.containers ?? []) if (!containers.some((x) => x.name === c.name)) containers.push(buildContainer(c));

  if (up.tables.length !== s.tables.length) note(who, `source has ${up.tables.length} tables, Air Bladder ${s.tables.length}`);
  const tables = up.tables.map((t, ti) => {
    const abT = s.tables[ti] ?? { options: [] };
    if (normalise(abT.question) !== normalise(t.question)) note(who, `table ${ti + 1} question differs: "${t.question}" vs Air Bladder "${abT.question}"`);
    if (t.options.length !== (abT.options?.length ?? 0)) note(who, `table ${ti + 1}: ${t.options.length} options printed, Air Bladder has ${abT.options?.length ?? 0}`);
    return {
      question: t.question,
      die: t.die,
      options: t.options.map((o, oi) => {
        const abO = abT.options?.[oi] ?? {};
        const where = `${who} t${ti + 1}o${oi + 1}`;
        const opt = { description: o.description };
        if (o.gearBudget) opt.gearBudget = o.gearBudget;
        else if (abO.bonusGold) opt.bonusGold = abO.bonusGold;
        if (o.bonusGold && o.bonusGold !== opt.bonusGold) note(where, `prose says +${o.bonusGold}gp, Air Bladder ${abO.bonusGold ?? "none"}`);
        const refs = (abO.items ?? []).map((ref) => {
          // A label Air Bladder renamed ("Crystal Prism" for the printed "Crytal Prism",
          // "Western Yew Bow" for "Western Yew") goes back to the printed name when the
          // option grants one item and the prose marks exactly one.
          const bare = normalise(ref.name).replace(/\s*\(.*\)$/, "");
          if (abO.items.length === 1 && o.items?.length === 1 && !normalise(o.description).includes(bare)) {
            note(where, `item "${ref.name}" renamed to the printed "${o.items[0].name}"`);
            return { ...ref, name: o.items[0].name };
          }
          return ref;
        });
        const items = refs.map((ref) => buildItem(ref, o.description, where, o.items, refs.length === 1));
        if (items.length) opt.items = items;
        const cs = (abO.containers ?? []).map((c) => o.containers?.find((x) => x.name.toLowerCase() === c.name.toLowerCase()) ?? buildContainer(c));
        if (cs.length) opt.containers = cs;
        return opt;
      }),
    };
  });
  return {
    id,
    name: up.name,
    description: up.description,
    names: up.names,
    startingGold: up.startingGold,
    startingGear: up.startingGear,
    ...(containers.length ? { containers } : {}),
    ...(s.secondBond ? { extraBonds: 1 } : {}),
    tables,
  };
}

/* ------------------------------------------------------------------ Cairn 2e */

async function seed2e() {
  const src = source("cairn-2e");
  const out = [];
  for (const ab of readPack("backgrounds-2e")) {
    const slug = slugify(ab.name);
    const { record: up } = parse2e(await upstream(`second-edition/backgrounds/${slug}.md`));
    out.push(attribute(merge(up, ab.system, `2e/${slug}`, slug), src, { sourceUrl: `https://cairnrpg.com/second-edition/backgrounds/${slug}/` }));
  }
  return out;
}

/* ------------------------------------------------------ Backgrounds for Cairn */

/**
 * Text from the PDF (the same extraction \`npm run import\` uses); structure from Air
 * Bladder's backgrounds-custom pack. Without --bfc-pdf, falls back to Air Bladder's
 * own transcription of the text and says so.
 */
async function seedBfc() {
  const src = source("backgrounds-for-cairn");
  const abByName = new Map(readPack("backgrounds-custom").map((d) => [d.name.toLowerCase(), d]));
  if (!bfcPdf) {
    note("backgrounds-for-cairn", "no --bfc-pdf given: text taken from Air Bladder's transcription, not the PDF");
    return [...abByName.values()].map((ab) => {
      const s = ab.system;
      const up = {
        name: ab.name,
        description: plain(s.description),
        names: s.names,
        startingGold: "3d6",
        startingGear: s.startingGear.map((ref) => buildItem(ref, "", `2e/${slugify(ab.name)}`)),
        tables: s.tables.map((t) => ({ question: t.question, die: `d${t.options.length}`, options: t.options.map((o) => ({ description: o.description })) })),
      };
      return attribute(merge(up, s, `2e/${slugify(ab.name)}`, slugify(ab.name)), src, {});
    });
  }
  const { drafts } = await importFile(bfcPdf);
  return drafts.map(({ record: up }) => {
    const ab = abByName.get(up.name.toLowerCase());
    if (!ab) { note(`2e/${up.id}`, "not in Air Bladder: no item structure"); return attribute(up, src, {}); }
    return attribute(merge(up, ab.system, `2e/${up.id}`, up.id), src, {});
  });
}

/* ----------------------------------------------------------------- Barebones */

async function seedBarebones() {
  const src = source("cairn-barebones");
  const sourceUrl = "https://cairnrpg.com/barebones/rules/barebones-character-creation/";
  const parsed = parseBarebones(await upstream("barebones/rules/barebones-character-creation.md"));
  for (const t of parsed.todos) note("barebones", t);

  // Cross-check against Air Bladder's Barebones pack by roll.
  const abByRoll = new Map(readPack("backgrounds-barebones").map((d) => [d.flags?.["air-bladder"]?.roll, d]));
  for (const b of parsed.backgrounds) {
    const ab = abByRoll.get(b.roll);
    if (!ab) note("barebones", `roll ${b.roll} ${b.name}: not in Air Bladder`);
    else if (ab.name !== b.name) note("barebones", `roll ${b.roll}: "${b.name}" vs Air Bladder "${ab.name}"`);
  }
  if (JSON.stringify(parsed.commonGear) !== JSON.stringify(src.commonGear)) {
    note("barebones", `common gear in the text ${JSON.stringify(parsed.commonGear)} differs from sources/cairn-barebones.yml`);
  }
  const backgrounds = parsed.backgrounds.map((b) => attribute(b, src, { sourceUrl }));
  const tables = parsed.tables.map((t) => attribute(t, src, { sourceUrl }));
  return { backgrounds, tables };
}

/* --------------------------------------------------------------------- write */

const twoE = await seed2e();
const bfc = await seedBfc();
const bb = await seedBarebones();

if (!dry) {
  for (const dir of ["backgrounds/2e/cairn-2e", "backgrounds/2e/backgrounds-for-cairn", "backgrounds/barebones/cairn-barebones", "tables/barebones/cairn-barebones"]) {
    fs.rmSync(path.join(ROOT, dir), { recursive: true, force: true });
  }
  for (const r of twoE) writeRecord(path.join(ROOT, "backgrounds/2e/cairn-2e", `${r.id}.yml`), "2e", r);
  for (const r of bfc) writeRecord(path.join(ROOT, "backgrounds/2e/backgrounds-for-cairn", `${r.id}.yml`), "2e", r);
  for (const r of bb.backgrounds) writeRecord(path.join(ROOT, "backgrounds/barebones/cairn-barebones", `${r.id}.yml`), "barebones", r);
  for (const r of bb.tables) writeRecord(path.join(ROOT, "tables/barebones/cairn-barebones", `${r.id}.yml`), "table", r);
}
console.log(`${dry ? "Would write" : "Wrote"}: ${twoE.length} Cairn 2e, ${bfc.length} Backgrounds for Cairn, ${bb.backgrounds.length} Barebones, ${bb.tables.length} tables.`);
if (report.length) {
  console.log(`\n${report.length} note(s) to review:`);
  for (const r of report) console.log(`  ${r}`);
}
