import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { buildFiles } from "../tools/build.mjs";
import { getAjv, ROOT } from "../tools/lib/repo.mjs";
import { normalise } from "../tools/lib/text.mjs";
import { licenseLabel } from "../tools/lib/attribute.mjs";
import { BACKGROUND_KINDS } from "../tools/lib/kinds.mjs";

test("the build is deterministic and matches the committed dist/", () => {
  const a = buildFiles();
  const b = buildFiles();
  assert.deepEqual([...a.entries()], [...b.entries()]);
  for (const [rel, content] of a) {
    const p = path.join(ROOT, rel);
    assert.ok(fs.existsSync(p), `${rel} is not committed; run npm run build`);
    assert.equal(fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n"), content, `${rel} is out of date; run npm run build`);
  }
});

test("bundles validate against bundle.schema.json and every record stands alone", () => {
  const files = buildFiles();
  const validate = getAjv().getSchema("bundle.schema.json");
  const bundles = [...files.keys()].filter((k) => /^dist\/bundle-[a-z0-9-]+\.json$/.test(k));
  assert.ok(bundles.includes("dist/bundle-all.json") && bundles.length >= 3, bundles.join(", "));
  for (const name of bundles) {
    const data = JSON.parse(files.get(name));
    delete data.$schema;
    assert.ok(validate(data), `${name}: ${JSON.stringify(validate.errors?.slice(0, 3))}`);
  }
  // Each record also validates against its own kind's schema (the bundle schema only
  // says it is *some* background).
  const all = JSON.parse(files.get("dist/bundle-all.json"));
  for (const [kind, list] of Object.entries(all.backgrounds)) {
    const own = getAjv().getSchema(BACKGROUND_KINDS[kind].schema);
    for (const r of list) assert.ok(own(r), `${kind}/${r.id}: ${JSON.stringify(own.errors?.slice(0, 2))}`);
  }
  const index = JSON.parse(files.get("dist/index.json"));
  assert.deepEqual(index.counts, { "2e": 27, barebones: 100, "liminal-horror": 52, "glowburn-and-radscars": 0, tables: 4 });
  for (const r of index.records) {
    const rec = JSON.parse(files.get(`dist/${r.path}`));
    assert.ok(["CC-BY-SA-4.0", "CC-BY-4.0"].includes(rec.license.id), r.path);
    assert.ok(rec.attribution.text.includes(licenseLabel(rec.license)), r.path);
  }
});

// Round trip against Air Bladder's YAML: nothing Air Bladder knows about a background
// may be lost. Skipped when the Air Bladder checkout is not on this machine.
const AB = process.env.AIR_BLADDER ?? "C:/Users/domin/code/air-bladder";
const abPacks = path.join(AB, "src", "packs");
test("round trip: dist/bundle-2e.json keeps everything Air Bladder's backgrounds hold", { skip: !fs.existsSync(abPacks) && "Air Bladder checkout not found (set AIR_BLADDER)" }, () => {
  const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, "dist/bundle-2e.json"), "utf8"));
  const byName = new Map(bundle.backgrounds.map((b) => [b.name.toLowerCase(), b]));
  const RENAMED = new Map([["crystal prism", "crytal prism"], ["single gem", "gem"]]); // Air Bladder corrections; the database keeps the printed name
  for (const pack of ["backgrounds-2e", "backgrounds-custom"]) {
    for (const f of fs.readdirSync(path.join(abPacks, pack)).filter((f) => f.endsWith(".yml"))) {
      const ab = YAML.parse(fs.readFileSync(path.join(abPacks, pack, f), "utf8"));
      const db = byName.get(ab.name.toLowerCase());
      assert.ok(db, `${ab.name} missing from the bundle`);
      assert.deepEqual(db.names, ab.system.names, `${ab.name}: names`);
      assert.equal(db.tables.length, ab.system.tables.length, `${ab.name}: table count`);
      ab.system.tables.forEach((t, ti) => {
        assert.equal(normalise(db.tables[ti].question), normalise(t.question), `${ab.name}: question ${ti + 1}`);
        t.options.forEach((o, oi) => {
          const d = db.tables[ti].options[oi];
          assert.ok(d, `${ab.name}: table ${ti + 1} option ${oi + 1} missing`);
          const want = (o.items ?? []).map((i) => {
            const n = i.name.toLowerCase();
            return RENAMED.get(n) ?? n.replace(/ bow$/, "");
          });
          const got = (d.items ?? []).map((i) => i.name.toLowerCase());
          assert.deepEqual(got, want, `${ab.name}: table ${ti + 1} option ${oi + 1} items`);
          const gold = d.bonusGold ?? d.gearBudget;
          assert.equal(gold, o.bonusGold, `${ab.name}: table ${ti + 1} option ${oi + 1} gold`);
          assert.deepEqual((d.containers ?? []).map((c) => c.name.toLowerCase()), (o.containers ?? []).map((c) => c.name.toLowerCase()), `${ab.name}: table ${ti + 1} option ${oi + 1} containers`);
        });
      });
    }
  }
});
