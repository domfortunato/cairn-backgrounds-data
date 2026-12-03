// The record kinds this database knows. Pure data, no Node imports, so the website and
// the submission form use the same list as the validator and the build.
//
// A *background kind* is one game's (or one format's) shape of background. Its records
// live in backgrounds/<kind>/<source>/<id>.yml, and any roll tables that belong to it in
// tables/<kind>/<source>/<id>.yml. Each source declares the one kind it publishes.
//
// To add a variant: write schema/background-<kind>.schema.json, add an entry here, and
// add the kind to schema/source.schema.json and schema/bundle.schema.json.

/** Faces of each die the schemas allow. */
export const FACES = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d66: 36, d100: 100 };

/** Item stats only some games print. Every other item field is allowed everywhere. */
export const GAME_ITEM_STATS = ["stability"];

export const BACKGROUND_KINDS = {
  "2e": {
    label: "Cairn 2e",
    game: "Cairn Second Edition",
    schema: "background-2e.schema.json",
    itemStats: [],
    order: ["id", "name", "source", "description", "names", "startingGold", "startingGear", "containers", "extraBonds", "tables", "keywords", "license", "attribution"],
  },
  barebones: {
    label: "Cairn Barebones",
    game: "Cairn Barebones Edition",
    schema: "background-barebones.schema.json",
    rollDie: "d100",
    completeRolls: true, // every face of the d100 must have exactly one background
    itemStats: [],
    order: ["id", "name", "source", "roll", "items", "containers", "keywords", "license", "attribution"],
  },
  "liminal-horror": {
    label: "Liminal Horror",
    game: "Liminal Horror",
    schema: "background-liminal-horror.schema.json",
    rollGroup: "type", // backgrounds, archetypes and funnel backgrounds are numbered separately
    itemStats: ["stability"],
    order: ["id", "name", "source", "type", "roll", "description", "items", "grants", "keywords", "license", "attribution"],
  },
  "glowburn-and-radscars": {
    label: "Glowburn and Radscars",
    game: "Glowburn and Radscars",
    schema: "background-glowburn-and-radscars.schema.json",
    rollDie: "d4",
    rollGroup: "hp", // each HP value has its own 1d4 list of birth augurs
    completeRolls: true,
    itemStats: [],
    order: ["id", "name", "source", "type", "hp", "roll", "description", "items", "containers", "abilities", "abilityChoice", "appearanceTable", "keywords", "license", "attribution"],
  },
};

export const TABLE_KIND = {
  label: "Roll table",
  schema: "table.schema.json",
  order: ["id", "name", "source", "die", "description", "results", "license", "attribution"],
};

/** Every kind a record can have: the background kinds plus "table". */
export const KINDS = { ...BACKGROUND_KINDS, table: TABLE_KIND };

export const isBackgroundKind = (k) => Object.hasOwn(BACKGROUND_KINDS, k);

/** Where a record lives in the repository. */
export function recordPath(kind, tableKind, source, id) {
  return kind === "table" ? `tables/${tableKind}/${source}/${id}.yml` : `backgrounds/${kind}/${source}/${id}.yml`;
}
