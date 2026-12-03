// Kinds, licences, keywords and game-specific item stats.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validateRepo } from "../tools/lib/repo.mjs";
import { attribute, withKeywordsNote, KEYWORDS_NOTE } from "../tools/lib/attribute.mjs";
import { parseStatTokens } from "../tools/lib/text.mjs";
import { tempRepo, mutate, readY, writeY, cleanup, untag } from "./helpers.mjs";

const KW = "backgrounds/2e/cairn-2e/kettlewright.yml";
const ACOLYTE = "backgrounds/barebones/cairn-barebones/acolyte.yml";
const VOCAB = {
  groups: [{ id: "theme", label: "Theme" }],
  keywords: [
    { id: "arcane", label: "Arcane", group: "theme", description: "Magic is central." },
    { id: "crafting", label: "Crafting", group: "theme", description: "Makes things." },
  ],
};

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
const expectValid = (fn) => assert.deepEqual(errorsAfter(fn), []);

/** A CC BY 4.0 source publishing one 2e background, copied from Kettlewright. */
function addCcBySource(root) {
  const src = {
    ...readY(root, "sources/cairn-2e.yml"),
    id: "open-test",
    title: "Open Test Backgrounds",
    firstParty: false,
    license: { id: "CC-BY-4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
    attribution: "Open Test Backgrounds by Yochai Gal, licensed CC BY 4.0.",
  };
  writeY(root, "sources/open-test.yml", src);
  const { license, attribution, ...rest } = readY(root, KW);
  writeY(root, "backgrounds/2e/open-test/open-kettlewright.yml", attribute({ ...rest, id: "open-kettlewright" }, src));
}

// --- licences -------------------------------------------------------------------

test("a CC BY 4.0 source and its records are accepted", () => {
  expectValid(addCcBySource);
});

test("a CC BY 4.0 record's credit line must name CC BY 4.0", () => {
  expectError((root) => {
    addCcBySource(root);
    mutate(root, "backgrounds/2e/open-test/open-kettlewright.yml", (d) => { d.attribution.text = d.attribution.text.replace("CC BY 4.0", "CC BY-SA 4.0"); });
  }, /attribution\.text must name "CC BY 4\.0"/);
});

test("a licence id paired with another licence's URL is rejected", () => {
  expectError((root) => mutate(root, "sources/cairn-2e.yml", (d) => { d.license.id = "CC-BY-4.0"; }), /sources\/cairn-2e\.yml: schema: \/license must match exactly one schema in oneOf/);
});

// --- kinds ----------------------------------------------------------------------

test("a folder for an unknown kind is rejected", () => {
  expectError((root) => {
    writeY(root, "backgrounds/mothership/cairn-2e/kettlewright.yml", readY(root, KW));
  }, /unknown kind folder "mothership"/);
});

test("a record filed under a kind its source does not publish is rejected", () => {
  expectError((root) => {
    fs.mkdirSync(path.join(root, "backgrounds/2e/cairn-barebones"), { recursive: true });
    fs.renameSync(path.join(root, ACOLYTE), path.join(root, "backgrounds/2e/cairn-barebones/acolyte.yml"));
  }, /source "cairn-barebones" publishes barebones records, so this belongs under backgrounds\/barebones\/cairn-barebones\//);
});

test("a source must declare its kind", () => {
  expectError((root) => mutate(root, "sources/cairn-2e.yml", (d) => { delete d.kind; }), /must have required property 'kind'/);
});

test("a draft takes its kind from its source", () => {
  expectError((root) => {
    const d = readY(root, ACOLYTE);
    delete d.roll; // without a roll, shape-sniffing would call this a 2e draft
    writeY(root, "drafts/cairn-barebones/acolyte.yml", d);
  }, /drafts\/cairn-barebones\/acolyte\.yml: schema: \(root\) must have required property 'roll'/);
});

// --- keywords -------------------------------------------------------------------

// These tests bring their own vocabulary, so they start from untagged records.
const withVocab = (root) => { untag(root); writeY(root, "keywords.yml", VOCAB); };
const tag = (keywords) => (d) => Object.assign(d, withKeywordsNote({ ...d, keywords }));

test("a record with known, sorted keywords and the editorial note is accepted", () => {
  expectValid((root) => { withVocab(root); mutate(root, KW, tag(["arcane", "crafting"])); });
});

test("an unknown keyword is rejected", () => {
  expectError((root) => { withVocab(root); mutate(root, KW, tag(["steampunk"])); }, /unknown keyword "steampunk"/);
});

test("keywords out of order are rejected", () => {
  expectError((root) => { withVocab(root); mutate(root, KW, tag(["crafting", "arcane"])); }, /keywords must be in alphabetical order/);
});

test("keywords without the editorial note are rejected, and the note without keywords", () => {
  expectError((root) => { withVocab(root); mutate(root, KW, (d) => { d.keywords = ["arcane"]; }); }, /attribution\.changes must say "Keywords are editorial/);
  expectError((root) => { withVocab(root); mutate(root, KW, (d) => { d.attribution.changes += ` ${KEYWORDS_NOTE}`; }); }, /mentions keywords, but the record has none/);
});

test("a keyword in an unknown group is rejected", () => {
  expectError((root) => { untag(root); writeY(root, "keywords.yml", { ...VOCAB, groups: [] }); }, /keyword "arcane" is in unknown group "theme"/);
});

test("withKeywordsNote adds and removes the note idempotently", () => {
  const base = { name: "X", attribution: { changes: "Transcribed." } };
  const once = withKeywordsNote({ ...base, keywords: ["arcane"] });
  assert.equal(once.attribution.changes, `Transcribed. ${KEYWORDS_NOTE}`);
  assert.deepEqual(withKeywordsNote(once), once);
  assert.equal(withKeywordsNote({ ...once, keywords: [] }).attribution.changes, "Transcribed.");
});

// --- game-specific item stats ---------------------------------------------------

test("a Cairn record cannot use Liminal Horror's stability stat", () => {
  expectError((root) => mutate(root, KW, (d) => { d.startingGear[0].stability = 1; }), /2e records cannot use the item stat "stability"/);
});

test("the stat parser reads Stability and keeps non-lethal as a printed tag", () => {
  assert.deepEqual(parseStatTokens("+1 Stability"), { stability: 1 });
  assert.deepEqual(parseStatTokens("d6, **non-lethal**"), { damage: "d6", tags: ["non-lethal"] });
  assert.deepEqual(parseStatTokens("+1 Armor"), { armor: 1 });
});

// --- applying a keyword proposal ------------------------------------------------

test("apply-keywords writes the vocabulary and keywords, and the result validates", async () => {
  const { execFileSync } = await import("node:child_process");
  const root = tempRepo();
  untag(root);
  try {
    const proposal = path.join(root, "proposal.yml");
    writeY(root, "proposal.yml", { ...VOCAB, records: { "2e": { kettlewright: ["crafting", "arcane"] }, barebones: { acolyte: ["arcane"] } } });
    const run = (...extra) => execFileSync(process.execPath, ["tools/apply-keywords.mjs", proposal, "--root", root, ...extra], { encoding: "utf8" });
    assert.match(run(), /Dry run/);
    assert.equal(readY(root, KW).keywords, undefined, "a dry run writes nothing");
    run("--write");
    assert.deepEqual(readY(root, KW).keywords, ["arcane", "crafting"]);
    assert.ok(readY(root, ACOLYTE).attribution.changes.endsWith(KEYWORDS_NOTE));
    assert.deepEqual(validateRepo(root).errors, []);
  } finally {
    cleanup(root);
  }
});

test("apply-keywords refuses unknown keywords and records, writing nothing", async () => {
  const { execFileSync } = await import("node:child_process");
  const root = tempRepo();
  untag(root);
  try {
    writeY(root, "proposal.yml", { ...VOCAB, records: { "2e": { kettlewright: ["steampunk"], nobody: ["arcane"] } } });
    assert.throws(() => execFileSync(process.execPath, ["tools/apply-keywords.mjs", path.join(root, "proposal.yml"), "--root", root, "--write"], { encoding: "utf8", stdio: "pipe" }),
      (e) => /unknown keyword "steampunk"/.test(e.stderr) && /no 2e background "nobody"/.test(e.stderr));
    assert.equal(readY(root, KW).keywords, undefined);
  } finally {
    cleanup(root);
  }
});
