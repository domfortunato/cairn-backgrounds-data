import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validateRepo } from "../tools/lib/repo.mjs";
import { tempRepo, mutate, readY, writeY, cleanup } from "./helpers.mjs";

const KW = "backgrounds/2e/cairn-2e/kettlewright.yml";
const ACOLYTE = "backgrounds/barebones/cairn-barebones/acolyte.yml";
const GEAR = "tables/barebones/cairn-barebones/barebones-additional-gear.yml";

/** Run `fn` on a fresh copy and return the validator's error messages. */
function errorsAfter(fn) {
  const root = tempRepo();
  try {
    fn(root);
    return validateRepo(root).errors.map((e) => `${e.file}: ${e.message}`);
  } finally {
    cleanup(root);
  }
}
const expectError = (fn, pattern) => {
  const errs = errorsAfter(fn);
  assert.ok(errs.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errs.join("\n") || "(none)"}`);
};

test("the committed data is valid", () => {
  const { errors, counts } = validateRepo();
  assert.deepEqual(errors, []);
  assert.equal(counts["2e:cairn-2e"], 20);
  assert.equal(counts["2e:backgrounds-for-cairn"], 7);
  assert.equal(counts["barebones:cairn-barebones"], 100);
});

test("every record carries a complete licence and attribution block", () => {
  const { repo } = validateRepo();
  for (const r of repo.records) {
    assert.ok(["CC-BY-SA-4.0", "CC-BY-4.0"].includes(r.data.license.id), r.file);
    for (const k of ["title", "work", "authors", "copyright", "sourceUrl", "changes", "text"]) {
      assert.ok(r.data.attribution[k] && String(r.data.attribution[k]).trim(), `${r.file}: attribution.${k}`);
    }
  }
});

test("a blank attribution field is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.attribution.copyright = "  "; }), /attribution\/copyright/);
});

test("a missing attribution field is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { delete d.attribution.changes; }), /must have required property 'changes'/);
});

test("a record with no attribution at all is rejected", () => {
  expectError((root) => mutate(root, ACOLYTE, (d) => { delete d.attribution; }), /must have required property 'attribution'/);
});

test("a licence other than CC BY-SA 4.0 or CC BY 4.0 is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.license.id = "CC0-1.0"; }), /license\/id must be equal to one of the allowed values/);
});

test("a record whose licence disagrees with its source is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.license = { id: "CC-BY-4.0", url: "https://creativecommons.org/licenses/by/4.0/" }; }), /license does not match source "cairn-2e"/);
});

test("a source with a different licence is rejected", () => {
  expectError((root) => mutate(root, "sources/cairn-2e.yml", (d) => { d.license.id = "CC0-1.0"; }), /sources\/cairn-2e\.yml: schema: \/license\/id/);
});

test("attribution that disagrees with its source is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.attribution.authors = ["Someone Else"]; }), /attribution\.authors/);
  expectError((root) => mutate(root, KW, (d) => { d.attribution.work = "Cairn"; }), /attribution\.work/);
  expectError((root) => mutate(root, KW, (d) => { d.attribution.title = "Tinker"; }), /attribution\.title/);
});

test("a credit line that omits the author or licence is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.attribution.text = "Kettlewright from Cairn Second Edition."; }), /attribution\.text must name "Yochai Gal", "CC BY-SA 4.0"/);
});

test("a source must say where to support its author", () => {
  expectError((root) => mutate(root, "sources/backgrounds-for-cairn.yml", (d) => { delete d.support; }), /must have required property 'support'/);
  expectError((root) => mutate(root, "sources/backgrounds-for-cairn.yml", (d) => { d.support = []; }), /support must NOT have fewer than 1 items/);
});

test("every record carries its source's support links", () => {
  expectError((root) => mutate(root, KW, (d) => { delete d.attribution.support; }), /must have required property 'support'/);
  expectError((root) => mutate(root, KW, (d) => { d.attribution.support[0].url = "https://example.com/"; }), /attribution.support should match/);
});

test("an unknown source is rejected", () => {
  expectError((root) => {
    const d = readY(root, KW);
    d.source = "nowhere";
    d.id = "kettlewright";
    writeY(root, "backgrounds/2e/nowhere/kettlewright.yml", d);
    fs.rmSync(path.join(root, KW));
  }, /unknown source "nowhere"/);
});

test("a record filed under the wrong source folder is rejected", () => {
  expectError((root) => {
    fs.renameSync(path.join(root, KW), path.join(root, "backgrounds/2e/backgrounds-for-cairn/kettlewright.yml"));
  }, /does not match its folder/);
});

test("an id that does not match its file name is rejected", () => {
  expectError((root) => mutate(root, KW, (d) => { d.id = "tinker"; }), /does not match file name/);
});

test("a d6 table needs six options", () => {
  expectError((root) => mutate(root, KW, (d) => { d.tables[0].options.pop(); }), /is a d6 but has 5 options/);
});

test("a duplicate Barebones roll, and the gap it leaves, are rejected", () => {
  const errs = errorsAfter((root) => mutate(root, ACOLYTE, (d) => { d.roll = 2; }));
  assert.ok(errs.some((e) => /duplicate Cairn Barebones roll 2/.test(e)), errs.join("\n"));
  assert.ok(errs.some((e) => /missing rolls: 1$/.test(e)), errs.join("\n"));
});

test("a gap in a d100 table is rejected", () => {
  expectError((root) => mutate(root, GEAR, (d) => { d.results.splice(10, 1); }), /gap in ranges: 11 missing/);
});

test("a table result pointing at an unknown table is rejected", () => {
  expectError((root) => mutate(root, "tables/barebones/cairn-barebones/barebones-armor.yml", (d) => { d.results[0].table = "barebones-nope"; }), /unknown table "barebones-nope"/);
});

test("unknown fields are rejected, so typos cannot hide data", () => {
  expectError((root) => mutate(root, KW, (d) => { d.startingGear[0].usess = 3; }), /must NOT have additional properties \(usess\)/);
});

test("drafts are schema-checked", () => {
  expectError((root) => {
    const d = readY(root, KW);
    delete d.names;
    writeY(root, "drafts/cairn-2e/kettlewright.yml", d);
  }, /drafts\/cairn-2e\/kettlewright\.yml: schema: \(root\) must have required property 'names'/);
});
