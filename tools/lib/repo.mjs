// Load and validate the database. Shared by validate.mjs, build.mjs and the tests,
// so all three agree on what a valid repository is.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { KINDS, BACKGROUND_KINDS, GAME_ITEM_STATS, FACES, isBackgroundKind } from "./kinds.mjs";
import { KEYWORDS_NOTE, licenseLabel } from "./attribute.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCHEMA_DIR = path.join(ROOT, "schema");

export const SCHEMA_FOR_KIND = {
  source: "source.schema.json",
  keywords: "keywords.schema.json",
  ...Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.schema])),
};

export { FACES } from "./kinds.mjs";

let ajvCache = null;
export function getAjv() {
  if (ajvCache) return ajvCache;
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  for (const f of fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith(".schema.json"))) {
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, f), "utf8")), f);
  }
  ajvCache = ajv;
  return ajv;
}

const ymlFiles = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith(".yml") && !f.startsWith("_")).sort()
    : [];
const subdirs = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    : [];

function readYaml(file, errors) {
  try {
    const doc = YAML.parseDocument(fs.readFileSync(file, "utf8"), { uniqueKeys: true });
    if (doc.errors.length) throw doc.errors[0];
    return doc.toJS();
  } catch (e) {
    errors.push({ file, message: `YAML parse error: ${e.message}` });
    return null;
  }
}

/**
 * Every record in the repository.
 * Layout: sources/<id>.yml, keywords.yml, backgrounds/<kind>/<source>/<id>.yml,
 * tables/<kind>/<source>/<id>.yml, drafts/<source>/<id>.yml (kind from the source).
 * <kind> is a background kind from tools/lib/kinds.mjs.
 */
export function loadRepo(root = ROOT) {
  const errors = [];
  const sources = ymlFiles(path.join(root, "sources")).map((f) => {
    const file = path.join(root, "sources", f);
    return { file, kind: "source", data: readYaml(file, errors) };
  });
  const kwFile = path.join(root, "keywords.yml");
  const keywords = fs.existsSync(kwFile) ? { file: kwFile, kind: "keywords", data: readYaml(kwFile, errors) } : null;

  const records = [];
  const scan = (top, recordKind) => {
    const base = path.join(root, top);
    for (const folderKind of subdirs(base)) {
      if (!isBackgroundKind(folderKind)) {
        errors.push({ file: path.join(base, folderKind), message: `unknown kind folder "${folderKind}"; known kinds: ${Object.keys(BACKGROUND_KINDS).join(", ")}` });
        continue;
      }
      for (const src of subdirs(path.join(base, folderKind))) {
        for (const f of ymlFiles(path.join(base, folderKind, src))) {
          const file = path.join(base, folderKind, src, f);
          records.push({ file, kind: recordKind ?? folderKind, folderKind, folderSource: src, data: readYaml(file, errors) });
        }
      }
    }
  };
  scan("backgrounds");
  scan("tables", "table");

  const kindOfSource = new Map(sources.filter((s) => s.data?.id).map((s) => [s.data.id, s.data.kind]));
  const drafts = [];
  const dbase = path.join(root, "drafts");
  for (const src of subdirs(dbase)) {
    for (const f of ymlFiles(path.join(dbase, src))) {
      const file = path.join(dbase, src, f);
      const data = readYaml(file, errors);
      drafts.push({ file, kind: kindOf(data, kindOfSource.get(src)), folderKind: kindOfSource.get(src), folderSource: src, data, draft: true });
    }
  }
  return { root, sources, keywords, records, drafts, errors };
}

/**
 * A draft's kind: a table if it has results, otherwise its source's kind. Without a known
 * source, guess from the shape (a roll number means Barebones).
 */
export function kindOf(data, sourceKind) {
  if (data && typeof data === "object" && "results" in data) return "table";
  if (sourceKind && isBackgroundKind(sourceKind)) return sourceKind;
  if (data && typeof data === "object" && "roll" in data) return "barebones";
  return "2e";
}

/** Call fn(item, where) for every item in a record, wherever it sits. */
export function forEachItem(node, fn, where = "") {
  if (Array.isArray(node)) { node.forEach((x, i) => forEachItem(x, fn, `${where}[${i}]`)); return; }
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    if ((k === "items" || k === "startingGear") && Array.isArray(v)) v.forEach((it, i) => fn(it, `${where}/${k}[${i}]`));
    else if (k === "item" && v && typeof v === "object") fn(v, `${where}/item`);
    else if (k !== "attribution" && k !== "license") forEachItem(v, fn, where ? `${where}/${k}` : k);
  }
}

const rel = (root, file) => path.relative(root, file).split(path.sep).join("/");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function schemaErrors(entry, root) {
  const ajv = getAjv();
  const validate = ajv.getSchema(SCHEMA_FOR_KIND[entry.kind]);
  if (validate(entry.data)) return [];
  return validate.errors.map((e) => ({
    file: rel(root, entry.file),
    message: `schema: ${e.instancePath || "(root)"} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ""}`,
  }));
}

/** Validate a repository. Returns { errors, counts, sources, records }. */
export function validateRepo(root = ROOT) {
  const repo = loadRepo(root);
  const errors = repo.errors.map((e) => ({ ...e, file: rel(root, e.file) }));
  const err = (entry, message) => errors.push({ file: rel(root, entry.file), message });

  // 1. Schema, for everything that parsed.
  for (const entry of [...repo.sources, ...(repo.keywords ? [repo.keywords] : []), ...repo.records, ...repo.drafts]) {
    if (entry.data) errors.push(...schemaErrors(entry, root));
  }

  // 1b. The keyword vocabulary.
  const vocab = new Set();
  if (repo.keywords?.data) {
    const kw = repo.keywords;
    const groups = new Set((kw.data.groups ?? []).map((g) => g.id));
    for (const k of kw.data.keywords ?? []) {
      if (vocab.has(k.id)) err(kw, `duplicate keyword "${k.id}"`);
      vocab.add(k.id);
      if (!groups.has(k.group)) err(kw, `keyword "${k.id}" is in unknown group "${k.group}"`);
    }
  }

  // 2. Sources.
  const sourceById = new Map();
  for (const s of repo.sources) {
    if (!s.data) continue;
    const base = path.basename(s.file, ".yml");
    if (s.data.id !== base) err(s, `id "${s.data.id}" does not match file name "${base}"`);
    sourceById.set(s.data.id, s.data);
  }

  // 3. Records: file name, folder, source, licence and attribution agreement.
  const ids = new Map(); // kind -> Map(id -> file)
  for (const r of repo.records) {
    const d = r.data;
    if (!d) continue;
    const base = path.basename(r.file, ".yml");
    if (d.id !== base) err(r, `id "${d.id}" does not match file name "${base}"`);
    if (d.source !== r.folderSource) err(r, `source "${d.source}" does not match its folder "${r.folderSource}"`);

    const kindIds = ids.get(r.kind) ?? new Map();
    ids.set(r.kind, kindIds);
    if (kindIds.has(d.id)) err(r, `duplicate ${r.kind} id "${d.id}" (also ${kindIds.get(d.id)})`);
    else kindIds.set(d.id, rel(root, r.file));

    const src = sourceById.get(d.source);
    if (!src) { err(r, `unknown source "${d.source}" (no sources/${d.source}.yml)`); continue; }
    if (src.kind && r.folderKind !== src.kind) {
      err(r, `source "${src.id}" publishes ${src.kind} records, so this belongs under ${r.kind === "table" ? "tables" : "backgrounds"}/${src.kind}/${src.id}/`);
    }
    errors.push(...attributionErrors(r, src).map((message) => ({ file: rel(root, r.file), message })));
  }

  // 3b. Keywords and game-specific item stats, on records and drafts alike.
  for (const r of [...repo.records, ...repo.drafts]) {
    const d = r.data;
    if (!d) continue;
    const kws = Array.isArray(d.keywords) ? d.keywords : [];
    for (const k of kws) if (!vocab.has(k)) err(r, `unknown keyword "${k}"; keywords must be listed in keywords.yml`);
    if (kws.join("\n") !== [...kws].sort().join("\n")) err(r, `keywords must be in alphabetical order`);
    const allowed = new Set(KINDS[r.kind]?.itemStats ?? []);
    forEachItem(d, (item, where) => {
      for (const stat of GAME_ITEM_STATS) {
        if (item && stat in item && !allowed.has(stat)) err(r, `${where} ("${item.name}"): ${r.kind} records cannot use the item stat "${stat}"`);
      }
    });
  }

  // 4. Shape rules the schema cannot express.
  const tableKeys = new Set(repo.records.filter((r) => r.kind === "table" && r.data).map((r) => `${r.data.source}/${r.data.id}`));
  for (const r of repo.records.filter((r) => r.data?.appearanceTable)) {
    if (!tableKeys.has(`${r.data.source}/${r.data.appearanceTable}`)) err(r, `appearanceTable "${r.data.appearanceTable}" is not a table of source "${r.data.source}"`);
  }
  for (const r of repo.records.filter((r) => r.kind === "2e" && r.data)) {
    (r.data.tables ?? []).forEach((t, i) => {
      const faces = FACES[t.die];
      if (faces && t.options?.length !== faces) {
        err(r, `tables[${i}] ("${t.question}") is a ${t.die} but has ${t.options?.length} options; it needs ${faces}`);
      }
    });
  }
  for (const [kind, def] of Object.entries(BACKGROUND_KINDS).filter(([, def]) => def.rollDie || def.rollGroup)) {
    const faces = FACES[def.rollDie];
    // Rolls are unique per source, or per source and group (e.g. Liminal Horror's type).
    const groupKey = (r) => (def.rollGroup ? `${r.data.source}/${r.data[def.rollGroup]}` : r.data.source);
    const bySource = groupBy(repo.records.filter((r) => r.kind === kind && r.data && r.data.roll !== undefined), groupKey);
    for (const [src, list] of bySource) {
      const seen = new Map();
      for (const r of list) {
        if (faces && r.data.roll > faces) err(r, `roll ${r.data.roll} is off a ${def.rollDie}`);
        if (seen.has(r.data.roll)) err(r, `duplicate ${def.label}${def.rollGroup ? ` ${r.data[def.rollGroup]}` : ""} roll ${r.data.roll} (also ${seen.get(r.data.roll)})`);
        else seen.set(r.data.roll, r.data.id);
      }
      if (!def.completeRolls) continue;
      const missing = [];
      for (let n = 1; n <= faces; n++) if (!seen.has(n)) missing.push(n);
      if (missing.length) {
        errors.push({ file: `backgrounds/${kind}/${src}/`, message: `${def.rollDie} table is missing rolls: ${compress(missing)}` });
      }
    }
  }
  const tablesBySource = groupBy(repo.records.filter((r) => r.kind === "table" && r.data), (r) => r.data.source);
  for (const [, list] of tablesBySource) {
    const tableIds = new Set(list.map((r) => r.data.id));
    for (const r of list) {
      const faces = FACES[r.data.die];
      const ranges = (r.data.results ?? []).map((x) => x.range).filter(Array.isArray);
      let next = 1;
      for (const [lo, hi] of ranges) {
        if (lo > hi) { err(r, `range [${lo}, ${hi}] runs backwards`); continue; }
        if (lo !== next) err(r, lo > next ? `gap in ranges: ${compress(span(next, lo - 1))} missing` : `range [${lo}, ${hi}] overlaps the one before`);
        next = Math.max(next, hi + 1);
      }
      if (faces && next !== faces + 1) err(r, `ranges end at ${next - 1}; a ${r.data.die} needs 1–${faces}`);
      for (const x of r.data.results ?? []) {
        if (x.table && !tableIds.has(x.table)) err(r, `result [${x.range}] points at unknown table "${x.table}"`);
      }
    }
  }

  const counts = {};
  for (const r of repo.records) {
    const key = `${r.kind}:${r.folderSource}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return { errors, counts, repo, sourceById, vocab };
}

/** Licence and attribution must be complete and agree with the source publication. */
export function attributionErrors(r, src) {
  const d = r.data;
  const a = d.attribution ?? {};
  const out = [];
  if (!same(d.license, src.license)) out.push(`license does not match source "${src.id}"`);
  if (typeof a.changes === "string") {
    const has = a.changes.includes(KEYWORDS_NOTE);
    if (d.keywords?.length && !has) out.push(`attribution.changes must say "${KEYWORDS_NOTE}" because the record has keywords`);
    if (!d.keywords?.length && has) out.push(`attribution.changes mentions keywords, but the record has none`);
  }
  if (a.title !== undefined && a.title !== d.name) out.push(`attribution.title "${a.title}" should be the record name "${d.name}"`);
  if (a.work !== undefined && a.work !== src.title) out.push(`attribution.work "${a.work}" should be the source title "${src.title}"`);
  if (a.authors !== undefined && !same(a.authors, src.authors)) out.push(`attribution.authors ${JSON.stringify(a.authors)} should be ${JSON.stringify(src.authors)}`);
  if (a.copyright !== undefined && a.copyright !== src.copyright) out.push(`attribution.copyright should be "${src.copyright}"`);
  if (a.support !== undefined && !same(a.support, src.support)) out.push(`attribution.support should match the support links in sources/${src.id}.yml`);
  if (typeof a.text === "string") {
    const missing = [d.name, src.title, ...src.authors, licenseLabel(src.license)].filter((s) => !a.text.includes(s));
    if (missing.length) out.push(`attribution.text must name ${missing.map((s) => `"${s}"`).join(", ")}`);
  }
  return out;
}

export function groupBy(list, key) {
  const m = new Map();
  for (const x of list) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function compress(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? `${nums[i]}` : `${nums[i]}–${nums[j]}`);
    i = j;
  }
  return out.join(", ");
}
