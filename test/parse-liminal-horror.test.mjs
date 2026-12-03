// Liminal Horror parser, and the rules that apply to its records.
//
// The excerpts below are short quotations, in the shape tools/import/pdf.mjs extracts them, from:
//  - Liminal Horror System Reference Document v3.0 by the Liminal Horror Dev Team (Goblin
//    Archives, Josh Domanski, Zach Hazard Vaupen, Jarrett Crader), CC BY 4.0,
//    https://liminalhorrorrpg.com/srd-one-page/
//  - Liminal Horror Legacy Edition by Goblin Archives, CC BY-SA 4.0,
//    https://liminalhorrorrpg.com/srdv1/
import test from "node:test";
import assert from "node:assert/strict";
import { parseLiminalHorror } from "../tools/import/parse-liminal-horror.mjs";
import { validateRepo } from "../tools/lib/repo.mjs";
import { tempRepo, mutate, cleanup } from "./helpers.mjs";

const SRD = `<!-- BACKGROUNDS -->
Backgrounds are the default starting point for new Investigators.
1. **Factory Worker:** Industrial apron (+1 Armor), safety harness, thermos.
2. **Bus Driver:** Lunchbox, comprehensive road map, taser (d6, **non-lethal**).
4. Garbage Collector: Cut resistant gloves (+1 Armor), hi-vis vest, reach extender, safety glasses.
15. **Administrative Assistant:** Extensive contacts, corporate credit card, expandable briefcase, taser (d6, **non-**
**lethal**).
19. **Teacher:** Coffee mug, scissors, large bag,

<!-- ARCHETYPES -->
Archetypes are expanded Backgrounds.
1. **Too Old:** The fight against the horrors that lie in the shadows is never ending, and you’ve been doing this a
long time. It’s time to find someone to pass the torch to. **Take:** Wedding ring (+1 Stability), hidden cane
sword (d8), detailed journal.
4. **Writers Retreat:** It’s been far too long since you put anything on your editor’s desk. Take: E-paper tablet, whittlin’ jackknife (d6), writing award, bottle of liquor.
7. **Bewitched:** You found an ancient leather book in an unusual place. **Take:**
Leather bound tome, two Rituals.

<!-- CREATING AN INVESTIGATOR PROCEDURE -->

<!-- FUNNEL BACKGROUNDS -->

## BACKGROUND ITEMS Roll 1d20:

| **d20** | **Label** | **Result** |
| :--- | :--- | :--- |
| **11** | Hospitality | Mace (d6, **non-lethal**), Walkie Talkies |
| **19** | Therapist | Memo Recorder, Small Revolver (d6, **discreet**) |

<!-- THE PARTY -->
`;

const LEGACY = `**BACKGROUND [roll d20 or choose]**
1 Journalist 6 Academic 11 Old Money 16 Gig-Worker
2 Store Clerk 7 Artist 12 Author 17 Trades
Private
3 8 Athlete 13 Skater 18 Social Work
Investigator
4 Cleric (ex?) 9 Criminal 14 Very Online 19 Finance
5 Medic 10 Food Service 15 Lawyer 20 Hospitality
7

<!-- GETTING TO KNOW YOUR CHARACTER -->`;

test("Liminal Horror backgrounds: name, printed number and items with stats", () => {
  const { backgrounds, todos } = parseLiminalHorror(SRD);
  assert.deepEqual(todos, []);
  const bg = backgrounds.filter((b) => b.type === "background");
  assert.deepEqual(bg[0], {
    id: "factory-worker", name: "Factory Worker", type: "background", roll: 1,
    items: [{ name: "Industrial apron", armor: 1 }, { name: "safety harness" }, { name: "thermos" }],
  });
  assert.deepEqual(bg[1].items[2], { name: "taser", damage: "d6", tags: ["non-lethal"] });
  assert.equal(bg[2].name, "Garbage Collector", "a name printed without bold is still read");
  assert.deepEqual(bg[3].items[3], { name: "taser", damage: "d6", tags: ["non-lethal"] }, "a hyphen wrapped across lines joins");
  assert.deepEqual(bg[4].items.map((i) => i.name), ["Coffee mug", "scissors", "large bag"], "a trailing comma adds nothing");
});

test("Liminal Horror archetypes: paragraph, items, and non-item grants kept word for word", () => {
  const arch = parseLiminalHorror(SRD).backgrounds.filter((b) => b.type === "archetype");
  assert.equal(arch[0].description, "The fight against the horrors that lie in the shadows is never ending, and you’ve been doing this a long time. It’s time to find someone to pass the torch to.");
  assert.deepEqual(arch[0].items, [{ name: "Wedding ring", stability: 1 }, { name: "hidden cane sword", damage: "d8" }, { name: "detailed journal" }]);
  assert.equal(arch[1].items.length, 4, "a Take: printed without bold is still read");
  assert.deepEqual(arch[2].items, [{ name: "Leather bound tome" }]);
  assert.deepEqual(arch[2].grants, ["two Rituals"]);
});

test("Liminal Horror funnel backgrounds come from the d20 table", () => {
  const fun = parseLiminalHorror(SRD).backgrounds.filter((b) => b.type === "funnel");
  assert.deepEqual(fun.map((b) => [b.id, b.roll]), [["funnel-hospitality", 11], ["funnel-therapist", 19]]);
  assert.deepEqual(fun[1].items[1], { name: "Small Revolver", damage: "d6", tags: ["discreet"] });
});

test("the Legacy names-only grid becomes a d20 table, wrapped names rejoined", () => {
  const { tables, todos } = parseLiminalHorror(LEGACY);
  assert.deepEqual(todos, []);
  assert.equal(tables[0].die, "d20");
  assert.equal(tables[0].results.length, 20);
  assert.deepEqual(tables[0].results[2], { range: [3, 3], text: "Private Investigator" });
  assert.deepEqual(tables[0].results[19], { range: [20, 20], text: "Hospitality" });
});

const LH = "backgrounds/liminal-horror/liminal-horror-srd-3";

test("Liminal Horror rolls are unique within each list, not across lists", () => {
  const root = tempRepo();
  try {
    assert.deepEqual(validateRepo(root).errors, [], "background 1, archetype 1 and funnel 1 coexist");
    mutate(root, `${LH}/bus-driver.yml`, (d) => { d.roll = 1; });
    const errs = validateRepo(root).errors.map((e) => e.message);
    assert.ok(errs.some((e) => /duplicate Liminal Horror background roll 1/.test(e)), errs.join("\n"));
  } finally {
    cleanup(root);
  }
});

test("Liminal Horror records may use the stability stat; their credit names CC BY 4.0", () => {
  const { repo } = validateRepo();
  const tooOld = repo.records.find((r) => r.kind === "liminal-horror" && r.data.id === "too-old").data;
  assert.equal(tooOld.items[0].stability, 1);
  assert.equal(tooOld.license.id, "CC-BY-4.0");
  assert.match(tooOld.attribution.text, /licensed CC BY 4\.0/);
});
