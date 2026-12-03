# Cairn Backgrounds Data

An open, machine-readable database of character backgrounds for
[Cairn](https://cairnrpg.com), the adventure game by Yochai Gal. It holds first-party and third-party
backgrounds, and backgrounds from games built on Cairn, all published under an open licence
([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) or
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), in documented schemas, so any
character generator, VTT system or sheet can import them.

| Collection | Format | Records | Source |
|---|---|---|---|
| Cairn Second Edition | 2e | 20 | [Cairn 2e](https://cairnrpg.com/second-edition/backgrounds/) by Yochai Gal |
| Backgrounds for Cairn | 2e | 7 | [Backgrounds for Cairn](https://magisterical.itch.io/backgrounds-for-cairn) by Gordon McCormick |
| Cairn Barebones Edition | Barebones | 100 + 3 creation tables | [Cairn Barebones](https://cairnrpg.com/barebones/) by Yochai Gal |
| Liminal Horror SRD v3.0 (CC BY 4.0) | Liminal Horror | 20 backgrounds, 12 archetypes, 20 funnel backgrounds | [Liminal Horror SRD](https://liminalhorrorrpg.com/srd-one-page/) by the Liminal Horror Dev Team |
| Liminal Horror Legacy Edition | Liminal Horror | 1 table (background names) | [Liminal Horror Legacy](https://liminalhorrorrpg.com/srdv1/) by Goblin Archives |

Each format is a **kind** with its own schema, because the games make characters
differently:

- **2e**: a description, ten names, starting gear and two roll tables of questions.
- **Barebones**: one row of a d100 table, a name and three items, plus the armor, weapon
  and additional-gear tables every Barebones character rolls on.
- **Liminal Horror**: a background (a profession and its items), an archetype (a paragraph
  of history and a "Take:" line) or a funnel background, each numbered in its own list.

`dist/index.json` lists every kind (`kinds`) with its label, game and schema. New kinds,
for other games built on Cairn, are added the same way.

## The website

**https://domfortunato.github.io/cairn-backgrounds-data/** lets you search and read every
record, filter by game, source, licence and keyword, and see each record's credit and where
to buy the book. It doubles as a proofreading tool: tick records as reviewed (kept in your
browser), show the stored item fields beside the text, and jump to "Edit on GitHub" or
"Report a problem" with the record filled in. Its **Submit** page builds a new record, or a
correction, in a form and opens it on GitHub as a pull request.

The site's copy of the data is also served at
`https://domfortunato.github.io/cairn-backgrounds-data/data/bundle-all.json` (always the
latest `main`; pin a release tag below if you need stability).

## Use the data

Fetch the built JSON. Pin a release tag so your app does not change under you:

```
https://raw.githubusercontent.com/domfortunato/cairn-backgrounds-data/v1.0.0/dist/bundle-all.json
https://cdn.jsdelivr.net/gh/domfortunato/cairn-backgrounds-data@v1.0.0/dist/bundle-all.json
```

Both hosts send CORS headers, so a browser app can fetch them directly. Replace `v1.0.0`
with `main` for the latest data.

| File | What it holds |
|---|---|
| `dist/bundle-<kind>.json` | Every background of one kind (e.g. `bundle-2e.json`, `bundle-barebones.json`), its tables, and the sources they cite |
| `dist/bundle-all.json` | Everything: `backgrounds: { "<kind>": [...], ... }`, `tables` |
| `dist/index.json` | Every record (kind, id, name, source, keywords, path), the kinds, the sources and counts |
| `dist/keywords.json` | The keyword vocabulary |
| `dist/<kind>/<id>.json`, `dist/tables/<id>.json` | One record per file |

Every file is described by a JSON Schema in [`schema/`](schema/). `schemaVersion` in each
bundle follows semantic versioning: a major bump means a breaking change.

### What you must show

Each record carries its own `license` and `attribution` blocks, so it stays correctly credited
even when you copy one record out of a bundle. When your app shows a background:

1. **Show `attribution.text`**, the ready-made credit line. It names the background, the
   work, the author and the licence.
2. **Link to `attribution.support[0].url`**, where players can buy the author's work. These
   authors chose to share their writing freely, so please send people their way.
3. If you redistribute the data, or text adapted from it, **keep each record under its
   `license`** (CC BY-SA 4.0 material stays CC BY-SA 4.0) and say what you changed. See
   [ATTRIBUTION.md](ATTRIBUTION.md).

### Keywords

Backgrounds may carry `keywords`, chosen from the controlled vocabulary in
[`keywords.yml`](keywords.yml) (also `dist/keywords.json`). Keywords help people find
backgrounds; they are **editorial additions by the database maintainers, not part of the
source**, and a record that has them says so in `attribution.changes`. Item `tags`, by
contrast, are keywords printed in the source.

### A 2e background, shortened

```json
{
  "id": "kettlewright",
  "name": "Kettlewright",
  "source": "cairn-2e",
  "description": "You are known by the smell of molten metal and the jingle of tin. ...",
  "names": ["Fergus", "Eon", "Bram", "..."],
  "startingGold": "3d6",
  "startingGear": [
    { "name": "Rations", "uses": 3 },
    { "name": "Gloves", "petty": true },
    { "name": "Hammer", "damage": "d6" }
  ],
  "tables": [
    {
      "question": "What is your trade?",
      "die": "d6",
      "options": [
        { "description": "You build small contraptions ... Take an extra 40gp ...", "bonusGold": 40 },
        { "description": "... Take 20gp worth of items from the gear table. ...", "gearBudget": 20 },
        {
          "description": "... Take a **smelting hammer** (d10, _bulky_) and a **tin helm** (+1 Armor). ...",
          "items": [
            { "name": "Smelting Hammer", "damage": "d10", "bulky": true },
            { "name": "Tin Helm", "armor": 1 }
          ]
        }
      ]
    }
  ],
  "license": { "id": "CC-BY-SA-4.0", "url": "https://creativecommons.org/licenses/by-sa/4.0/" },
  "attribution": {
    "title": "Kettlewright",
    "work": "Cairn Second Edition",
    "authors": ["Yochai Gal"],
    "copyright": "© Yochai Gal",
    "sourceUrl": "https://cairnrpg.com/second-edition/backgrounds/kettlewright/",
    "support": [{ "label": "Cairn Store: Player's Guide, Second Edition", "url": "https://store.cairnrpg.com/..." }],
    "changes": "Transcribed from the cairnrpg.com text into structured data. ...",
    "text": "\"Kettlewright\" from Cairn Second Edition by Yochai Gal (https://cairnrpg.com/...), licensed CC BY-SA 4.0 (...). Adapted into structured data."
  }
}
```

### Field reference

**2e background:** `id`, `name`, `source`, `description`, `names[]`, `startingGold` (dice),
`startingGear[]` (items), `containers[]` (optional), `extraBonds` (optional, extra rolls on
Bonds), `tables[]`, `license`, `attribution`.

- A **table** is `{ question, die, options[] }`. `options` lists one entry per face, in roll
  order: `options[0]` is a roll of 1.
- An **option** is `{ description, bonusGold?, gearBudget?, items[]?, containers[]? }`.
  - `bonusGold` is extra coin.
  - `gearBudget` means "take this many gp worth of items from the gear table".

**Barebones background:** `id`, `name`, `source`, `roll` (1–100), `items[]`,
`containers[]` (optional), `license`, `attribution`. The Rations, Torch and 3d6 gold every
Barebones character also gets are in `sources["cairn-barebones"].commonGear`.

**Liminal Horror background:** `id`, `name`, `source`, `type` (`background`, `archetype` or
`funnel`), `roll` (its number in that list), `description` (archetypes), `items[]`,
`grants[]` (what a "Take:" line grants that is not an item, word for word, e.g. "two
Rituals"), `license`, `attribution`.

All background kinds may also carry `keywords` (see [Keywords](#keywords)).

**Table:** `id`, `name`, `source`, `die`, `results[]`, `license`, `attribution`. Each result
is `{ range: [lo, hi] }` plus at least one of the following:
- `text`: a result that is not a single item, as printed;
- `item`;
- `container`;
- `table`: the id of another table to roll on.

**Item:** `name` (as printed), plus whichever of these the source gives:
- `damage` (dice), `armor` (0–3);
- `bulky`, `petty`, `blast`;
- `uses`, `charges`, `maxCharges`, `quantity`;
- `spell` (for a named spellbook or scroll);
- `description` (only text the source prints for the item);
- `stability` (Liminal Horror's "+N Stability"; only kinds that print it may use it);
- `tags[]` (any other printed keyword, word for word).

An item with `random` (`spellbook`, `scroll` or `gear`) is an instruction to roll, such as
Barebones' "Spellbook" (a random spellbook).

**Container:** `{ name, slots, kind?, description? }`, for a beast, vehicle or pet that holds
gear outside the character's slots. `kind` is `mount`, `vehicle`, `pet` or `container`.

**Text** fields hold the source's own words. Text from cairnrpg.com keeps its markdown
emphasis (`**bold**`, `_italic_`), with links removed. Text transcribed from PDFs is plain.

### Examples

JavaScript:

```js
const url = "https://raw.githubusercontent.com/domfortunato/cairn-backgrounds-data/v1.0.0/dist/bundle-2e.json";
const { backgrounds } = await (await fetch(url)).json();
const bg = backgrounds[Math.floor(Math.random() * backgrounds.length)];
const roll = (die) => Math.ceil(Math.random() * Number(die.slice(1)));
const answers = bg.tables.map((t) => ({ question: t.question, answer: t.options[roll(t.die) - 1] }));
console.log(bg.name, answers, bg.attribution.text, bg.attribution.support[0].url);
```

Python:

```python
import json, random, urllib.request
url = "https://raw.githubusercontent.com/domfortunato/cairn-backgrounds-data/v1.0.0/dist/bundle-barebones.json"
data = json.load(urllib.request.urlopen(url))
bg = next(b for b in data["backgrounds"] if b["roll"] == random.randint(1, 100))
print(bg["name"], [i["name"] for i in bg["items"]])
print(bg["attribution"]["text"], bg["attribution"]["support"][0]["url"])
```

## Add backgrounds

Third-party backgrounds are welcome if they are published under **CC BY-SA 4.0 or CC BY 4.0**. Every
record is transcribed **word for word** from its source and checked against it. Nothing is
paraphrased or machine-written. A few records are easiest through the website's **Submit**
form, which needs only a GitHub account. For a whole book, tools turn a PDF or markdown file
into draft records for you to review. See [CONTRIBUTING.md](CONTRIBUTING.md).

```
npm install
npm run import -- path/to/backgrounds.pdf --source <source-id>   # writes drafts/<source-id>/
npm run validate && npm test && npm run build
npm run build:site    # assembles the website in _site/; serve it with any static server
```

## Licence

- **Content** (`sources/`, `backgrounds/`, `tables/`, `dist/`): each record under its own
  licence, CC BY-SA 4.0 or CC BY 4.0; the compilation as a whole under CC BY-SA 4.0. See
  [LICENSE](LICENSE) and [ATTRIBUTION.md](ATTRIBUTION.md), which credits every source and
  links to where you can buy it.
- **Schemas and tools** (`schema/`, `tools/`, `test/`): MIT. See [LICENSE-CODE](LICENSE-CODE).

This is an independent project. It is not affiliated with Yochai Gal, Cairn Press or the
authors whose work it compiles. Their works are credited here as their licences require.
