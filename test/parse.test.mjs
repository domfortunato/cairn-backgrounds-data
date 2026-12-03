import test from "node:test";
import assert from "node:assert/strict";
import { parseItemText, statsFromProse, plain, slugify } from "../tools/lib/text.mjs";
import { parse2e } from "../tools/import/parse-2e.mjs";
import { parseBarebones } from "../tools/import/parse-barebones.mjs";
import { check } from "../tools/check-verbatim.mjs";

test("item text: stats become fields, free words stay as printed", () => {
  assert.deepEqual(parseItemText("Rations (3 uses)").item, { name: "Rations", uses: 3 });
  assert.deepEqual(parseItemText("Gloves (_petty_)").item, { name: "Gloves", petty: true });
  assert.deepEqual(parseItemText("Chainmail (2 Armor, _bulky_)").item, { name: "Chainmail", armor: 2, bulky: true });
  assert.deepEqual(parseItemText("Twin daggers (d6+d6, bulky)").item, { name: "Twin daggers", damage: "d6+d6", bulky: true });
  assert.deepEqual(parseItemText("Candle (3 uses, dim)").item, { name: "Candle", uses: 3, tags: ["dim"] });
  assert.deepEqual(parseItemText("Rope (25 ft)").item, { name: "Rope (25 ft)" });
  assert.deepEqual(parseItemText("Simple Instrument (Pipes, Lute, etc.)").item, { name: "Simple Instrument (Pipes, Lute, etc.)" });
  assert.deepEqual(parseItemText("Spring-Loaded trap (4 STR damage)").item, { name: "Spring-Loaded trap", tags: ["4 STR damage"] });
});

test("item text: spellbooks, scrolls and random grants", () => {
  assert.deepEqual(parseItemText("Spellbook (Charm)").item, { name: "Spellbook (Charm)", spell: "Charm" });
  assert.deepEqual(parseItemText("The Detect Magic Spellbook").item, { name: "The Detect Magic Spellbook", spell: "Detect Magic" });
  assert.deepEqual(parseItemText("Spellbook").item, { name: "Spellbook", random: "spellbook" });
  assert.deepEqual(parseItemText("Scroll of Random Spellbook (_petty_)").item, { name: "Scroll of Random Spellbook", random: "scroll", petty: true });
  const t = parseItemText("Spellbook (Thicket: A thicket of trees sprouts up.)").item;
  assert.equal(t.spell, "Thicket");
  assert.equal(t.description, "A thicket of trees sprouts up.");
});

test("item text: something with its own slots is a container", () => {
  assert.deepEqual(parseItemText("Cart (+4 slots, bulky when pulled)").container, { name: "Cart", slots: 4, kind: "vehicle", description: "bulky when pulled" });
  assert.deepEqual(parseItemText("Donkey (+4 slots, slow)").container, { name: "Donkey", slots: 4, kind: "mount", description: "slow" });
});

test("stats in prose belong to the item they follow, not the next one", () => {
  const prose = "Take a **Spyglass**, a **Necklace** (_petty_) worth 20gp, and a **Scroll** of Mirrorwalk (_petty_).";
  assert.equal(statsFromProse(prose, "Spyglass"), null);
  assert.deepEqual(statsFromProse(prose, "Necklace"), { petty: true });
  assert.deepEqual(statsFromProse(prose, "Scroll (Mirrorwalk)"), { petty: true });
  assert.deepEqual(statsFromProse("Western Yew (d6, _bulky_). Light and flexible.", "Western Yew Bow"), { damage: "d6", bulky: true });
});

test("plain and slugify", () => {
  assert.equal(plain("Take a **Long Sword** (d10, _bulky_) [gear](/x)"), "Take a Long Sword (d10, bulky) gear");
  assert.equal(slugify("Barber-Surgeon"), "barber-surgeon");
  assert.equal(slugify("Rónán's Café & Bar"), "ronan-s-cafe-and-bar");
});

const MD2E = `---
title: Tinker
---

# Tinker

> You fix things. Mostly.

## Names

Ada, Bo, Cy

## Starting Gear

- 3d6 Gold Pieces
- Rations (3 uses)
- Hammer (d6)
- Cart (+4 slots, bulky when pulled)

## What did you fix last? Roll 1d6:

| **d6** | **Result** |
| :--- | :--- |
| **1** | A mill. Take an extra 20gp. |
| **2** | A clock. Take 10gp worth of items from the [gear](/gear) table. |
| **3** | A sword. Take a **Long Sword** (d10, _bulky_). |
| **4** | A heart. Take **Courage**. |
| **5** | A road. |
| **6** | A wall. |  |

## What do you carry? Roll 1d6:

| **d6** | **Item** | **Description** |
| :--- | :--- | :--- |
| 1 | **Fire Eggs** | They explode (d8, _blast_). |
| 2 | **Black Tar** | Sticky. 3 uses. |
| 3 | **Catring** | 2 charges. Climb walls. |
| 4 | **A** | x |
| 5 | **B** | y |
| 6 | **C** | z |
`;

test("parse2e reads the cairnrpg.com layout", () => {
  const { record, todos } = parse2e(MD2E);
  assert.equal(record.name, "Tinker");
  assert.equal(record.description, "You fix things. Mostly.");
  assert.deepEqual(record.names, ["Ada", "Bo", "Cy"]);
  assert.equal(record.startingGold, "3d6");
  assert.deepEqual(record.startingGear, [{ name: "Rations", uses: 3 }, { name: "Hammer", damage: "d6" }]);
  assert.deepEqual(record.containers, [{ name: "Cart", slots: 4, kind: "vehicle", description: "bulky when pulled" }]);
  const [t1, t2] = record.tables;
  assert.equal(t1.question, "What did you fix last?");
  assert.equal(t1.die, "d6");
  assert.equal(t1.options.length, 6);
  assert.equal(t1.options[0].bonusGold, 20);
  assert.equal(t1.options[1].gearBudget, 10);
  assert.equal(t1.options[1].description, "A clock. Take 10gp worth of items from the gear table.");
  assert.deepEqual(t1.options[2].items, [{ name: "Long Sword", damage: "d10", bulky: true }]);
  assert.equal(t1.options[5].description, "A wall.", "a stray empty cell does not add a colon");
  assert.ok(todos.some((t) => /Courage/.test(t)), "a bold word without stats is a question for a human");
  assert.equal(t2.options[0].description, "**Fire Eggs**: They explode (d8, _blast_).");
  assert.deepEqual(t2.options[0].items, [{ name: "Fire Eggs", damage: "d8", blast: true }]);
  assert.deepEqual(t2.options[1].items, [{ name: "Black Tar", uses: 3 }]);
  assert.deepEqual(t2.options[2].items, [{ name: "Catring", charges: 2, maxCharges: 2 }]);
});

const MDBB = `## Background

| d100 | Background & Starting Gear |
| :--- | :--- |
| 1 | **Acolyte**: Incense, Parchment & Ink (3 uses), [Spellbook](/x) |
| 2 | **Peddler**: Cart (+4 slots, _bulky_), Rope (25 ft), Scroll of Random [Spellbook](/x)(_petty_) |

### Armor & Weapon

All PCs start with the following gear:
- 3d6 Gold Pieces
- Rations (3 uses)

#### Armor (d6)

| d6 | Armor |
| :---: | :--- |
| **1** | None. Roll for [Additional Gear](#additional-gear) |
| **2-6** | Shield (+1 Armor) |

#### Additional Gear

| d100 | Gear |
| --- | --- |
| 1-99 | Acid |
| 100 | Wagon (+8 slots, slow) |
`;

test("parseBarebones reads backgrounds, the common kit and roll tables", () => {
  const r = parseBarebones(MDBB);
  assert.deepEqual(r.backgrounds[0], { id: "acolyte", name: "Acolyte", roll: 1, items: [{ name: "Incense" }, { name: "Parchment & Ink", uses: 3 }, { name: "Spellbook", random: "spellbook" }] });
  assert.deepEqual(r.backgrounds[1].containers, [{ name: "Cart", slots: 4, kind: "vehicle", description: "bulky" }]);
  assert.deepEqual(r.backgrounds[1].items[1], { name: "Scroll of Random Spellbook", random: "scroll", petty: true });
  assert.deepEqual(r.commonGear, { startingGold: "3d6", items: [{ name: "Rations", uses: 3 }] });
  const armor = r.tables.find((t) => t.id === "barebones-armor");
  assert.deepEqual(armor.results[0], { range: [1, 1], text: "None. Roll for Additional Gear", table: "barebones-additional-gear" });
  assert.deepEqual(armor.results[1], { range: [2, 6], item: { name: "Shield", armor: 1 } });
  const gear = r.tables.find((t) => t.id === "barebones-additional-gear");
  assert.equal(gear.die, "d100");
  assert.deepEqual(gear.results[1], { range: [100, 100], container: { name: "Wagon", slots: 8, kind: "vehicle", description: "slow" } });
});

test("verbatim check catches reworded prose and ignores only formatting", () => {
  const ref = "| **1** | You build small contraptions (and don't ask). Take an extra 40gp. |";
  const ok = check([{ file: "a", data: { name: "X", tables: [{ question: "Q", options: [{ description: "You build small contraptions (and don’t ask). Take an extra 40gp." }] }] } }], `Q ${ref} X`);
  assert.deepEqual(ok.errors, []);
  const bad = check([{ file: "a", data: { name: "X", tables: [{ question: "Q", options: [{ description: "You make small contraptions (and don't ask). Take an extra 40gp." }] }] } }], `Q ${ref} X`);
  assert.equal(bad.errors.length, 1);
});
