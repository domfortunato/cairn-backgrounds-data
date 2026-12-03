// The website: its form logic (form state <-> record) and the assembled _site/.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { loadRepo, getAjv, SCHEMA_FOR_KIND, attributionErrors } from "../tools/lib/repo.mjs";
import { buildRecord, recordToState, fieldsFor } from "../tools/lib/form-record.mjs";
import { formatRecord } from "../tools/lib/yaml-format.mjs";
import { buildSite, SHARED } from "../tools/build-site.mjs";

const repo = loadRepo();
const sources = Object.fromEntries(repo.sources.map((s) => [s.data.id, s.data]));
const backgrounds = repo.records.filter((r) => r.kind !== "table");

function check(kind, record) {
  const ajv = getAjv();
  const ok = ajv.validate(SCHEMA_FOR_KIND[kind], record);
  assert.ok(ok, `${kind}/${record.id}: ${ajv.errorsText(ajv.errors)}`);
  assert.deepEqual(attributionErrors({ data: record }, sources[record.source]), []);
}

test("every record survives the form: rebuilt identically, or flagged as lossy", () => {
  let same = 0;
  const lossy = [];
  for (const r of backgrounds) {
    const { state, lossy: l } = recordToState(r.kind, r.data);
    const { record, path: p, problems } = buildRecord(r.kind, state, sources[r.data.source]);
    if (l.length) { lossy.push(r.data.id); continue; }
    assert.deepEqual(problems, [], `${r.data.id}: ${problems.join("; ")}`);
    assert.deepEqual(record, r.data, `${r.kind}/${r.data.id} changes when rebuilt by the form`);
    assert.equal(p, path.relative(repo.root, r.file).replace(/\\/g, "/"));
    // And it serialises to YAML that parses back to the same record.
    assert.deepEqual(YAML.parse(formatRecord(YAML, r.kind, record)), r.data);
    same++;
  }
  assert.ok(same > backgrounds.length * 0.9, `only ${same} of ${backgrounds.length} records round-trip`);
  assert.ok(lossy.length < 10, `lossy: ${lossy.join(", ")}`);
});

test("a new entry of each kind is a valid, credited record", () => {
  const firstSource = (kind) => Object.values(sources).find((s) => s.kind === kind);
  const entries = {
    "2e": {
      name: "Test Lamplighter", description: "You light the lamps.", names: "Ada\nBram",startingGold: "3d6", startingGear: "Ladder (bulky)\nTinderbox",
      tables: [{ question: "Why?", die: "d4", options: "One.\n\nTwo.\nitem: Rope (25ft)\n\nThree.\nbonus gold: 20\n\nFour." }],
    },
    barebones: { name: "Test Lamplighter", roll: "1", items: "Ladder (bulky)" },
    "liminal-horror": { name: "Test Archivist", type: "archetype", description: "You file things.", items: "Taser (d6, non-lethal)", grants: "two Rituals" },
    "glowburn-and-radscars": {
      name: "Test Mutant", type: "archetype", description: "You glow.", items: "Club (d6)",
      abilities: "Glow in the dark.", abilityInstruction: "Choose one:", abilityOptions: "Spines - You have spines.",
    },
  };
  for (const [kind, state] of Object.entries(entries)) {
    const src = firstSource(kind);
    const { record, path: p, problems } = buildRecord(kind, { ...state, source: src.id, keywords: [] }, src);
    assert.deepEqual(problems, [], `${kind}: ${problems.join("; ")}`);
    assert.equal(p, `backgrounds/${kind}/${src.id}/${record.id}.yml`);
    check(kind, record);
  }
});

test("the form reports missing fields and wrong table sizes", () => {
  const src = Object.values(sources).find((s) => s.kind === "2e");
  const { problems } = buildRecord("2e", { source: src.id, tables: [{ question: "Q", die: "d6", options: "a\n\nb" }] }, src);
  assert.ok(problems.some((p) => /Name is required/.test(p)));
  assert.ok(problems.some((p) => /Description is required/.test(p)));
  assert.ok(problems.some((p) => /d6 but has 2 options/.test(p)));
  assert.deepEqual(fieldsFor("liminal-horror", { type: "background" }).map((f) => f.key), ["type", "roll", "items"]);
});

test("build-site assembles pages, data, shared modules and the yaml browser build", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "cbd-site-"));
  try {
    buildSite(out);
    for (const f of ["index.html", "submit.html", "app.js", "submit.js", "config.js", "style.css", ".nojekyll",
      "data/bundle-all.json", "data/index.json", "lib/render.mjs", "vendor/yaml/index.js", ...SHARED.map((s) => `lib/${s}`)]) {
      assert.ok(fs.existsSync(path.join(out, f)), `missing ${f}`);
    }
    // Every relative module import in the site resolves inside _site/.
    const js = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === "vendor" || e.name === "data" ? [] : js(path.join(d, e.name))) : /\.m?js$/.test(e.name) ? [path.join(d, e.name)] : []);
    for (const f of js(out)) {
      for (const [, spec] of fs.readFileSync(f, "utf8").matchAll(/^\s*import[^"']*["']([^"']+)["']/gm)) {
        assert.ok(spec.startsWith("."), `${path.relative(out, f)} imports bare "${spec}", which a browser cannot load`);
        assert.ok(fs.existsSync(path.resolve(path.dirname(f), spec)), `${path.relative(out, f)} imports missing ${spec}`);
      }
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
