// Glowburn and Radscars parser. The fixture is INVENTED text laid out like Tesseract's
// reading of the book (page markers, OCR quirks such as "4," and ‡ read as "$"); it is
// not the book's text, which is only ever transcribed by OCR and proofread by a person.
import test from "node:test";
import assert from "node:assert/strict";
import { parseGlowburn } from "../tools/import/parse-glowburn.mjs";

const OCR = `<!-- page 16 -->
Birth Augur List
Each HP value has four birth augurs.

1 HP

1. The Example: Tin cup, copper wire spear (1d8)
2. The Sample: Dried beans (3 days rations, 1 slot), canvas
satchel (+4 inventory slots)
3. The Placeholder: Twine (50’), paper hat
4, The Fixture: Bark vest (1 armor), stick (1d6)
<!-- page 17 -->
2 HP

1. The Draft: Long hyphen-
ated thing, button

Starting Equipment
Everyone also gets things.
<!-- page 18 -->
Next, choose an Archetype; this picks abilities.

Tester
A careful sort. You check everything twice.

Starting Gear
Clipboard (d4), canvas satchel (+4 slots), Bow (d6) and 12 arrows

Starting Abilities

»» A tester always notices
the obvious.
» A tester may reroll once per day.

Choose one additional starting ability. Gain another when the
tester Finds a Bug

»» Keen Eye - Spot one hidden thing per
session.
»» Steady Hand - Never drops a clipboard.

$

Mutant Sort
Strange, and proud of it.

Starting Gear
Rock (d6), small shiny thing

Appearance
Roll a d20 on the following list, or choose your own.
1-10 Skin: Roll 1d4 (1) blue; (2) green; (3) striped;
(4) spotted
11-20 Ears: Roll 1d3 (1) none; (2) huge; (3) many

Starting Abilities
» A mutant sort begins with one mutation.
<!-- page 19 -->
Fighting isn’t the only way to handle a situation.
Initiative
» Not an ability - This is the next chapter.
`;

const { backgrounds, tables } = parseGlowburn(OCR);
const byId = Object.fromEntries(backgrounds.map((b) => [b.record.id, b]));

test("birth augurs: HP group, 1d4 roll, items and containers", () => {
  const augurs = backgrounds.filter((b) => b.record.type === "birth-augur").map((b) => b.record);
  assert.deepEqual(augurs.map((a) => [a.hp, a.roll, a.name]), [
    [1, 1, "The Example"], [1, 2, "The Sample"], [1, 3, "The Placeholder"], [1, 4, "The Fixture"], [2, 1, "The Draft"],
  ]);
  assert.deepEqual(augurs[0].items, [{ name: "Tin cup" }, { name: "copper wire spear", damage: "d8" }]);
  assert.deepEqual(augurs[1].items, [{ name: "Dried beans", tags: ["3 days rations", "1 slot"] }]);
  assert.deepEqual(augurs[1].containers, [{ name: "canvas satchel", slots: 4, kind: "container" }], "a wrapped line joins; +4 inventory slots is a container");
  assert.deepEqual(augurs[2].items[0], { name: "Twine (50’)" });
  assert.deepEqual(augurs[3].items[0], { name: "Bark vest", armor: 1 }, "OCR's '4,' still numbers the entry");
  assert.equal(augurs[4].items[0].name, "Long hyphen-ated thing", "a line-end hyphen is kept, for the proofreader to judge");
});

test("every OCR record says which page to proofread against, and to set petty by hand", () => {
  for (const b of backgrounds) {
    assert.ok(b.todos.some((t) => /^Proofread against page \d+/.test(t)), b.record.id);
    assert.ok(b.todos.some((t) => /petty/.test(t)), b.record.id);
  }
  assert.ok(byId["the-sample"].todos[0].includes("page 16"));
  assert.ok(byId["the-draft"].todos[0].includes("page 17"));
});

test("archetypes: tagline, gear, fixed abilities and the ability choice", () => {
  const t = byId.tester.record;
  assert.equal(t.description, "A careful sort. You check everything twice.");
  assert.deepEqual(t.items.map((i) => i.name), ["Clipboard", "Bow"]);
  assert.deepEqual(t.containers, [{ name: "canvas satchel", slots: 4, kind: "container" }]);
  assert.ok(byId.tester.todos.some((x) => /has words after its stats/.test(x)), "'Bow (d6) and 12 arrows' is flagged");
  assert.deepEqual(t.abilities, ["A tester always notices the obvious.", "A tester may reroll once per day."]);
  assert.deepEqual(t.abilityChoice, {
    instruction: "Choose one additional starting ability. Gain another when the tester Finds a Bug",
    options: [{ name: "Keen Eye", text: "Spot one hidden thing per session." }, { name: "Steady Hand", text: "Never drops a clipboard." }],
  });
});

test("an appearance list becomes a linked d20 table; the next chapter is not read", () => {
  const m = byId["mutant-sort"].record;
  assert.equal(m.appearanceTable, "mutant-sort-appearance");
  assert.deepEqual(m.abilities, ["A mutant sort begins with one mutation."]);
  assert.equal(backgrounds.length, 7, "nothing after 'Fighting isn’t the only way' becomes an archetype");
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].record, {
    id: "mutant-sort-appearance", name: "Appearance (Mutant Sort)", die: "d20",
    description: "Roll a d20 on the following list, or choose your own.",
    results: [
      { range: [1, 10], text: "Skin: Roll 1d4 (1) blue; (2) green; (3) striped; (4) spotted" },
      { range: [11, 20], text: "Ears: Roll 1d3 (1) none; (2) huge; (3) many" },
    ],
  });
});
