# Naming conventions

The cleanup renames freely. These are the rules, so four people renaming at once end up in
one style. When a case isn't covered, pick the closest rule and add the case here.

## Files and modules

- File names are kebab-case and name the one thing the file holds: `slash-sync.ts`, not
  `slash-command-manager.ts` for a responder plus three other jobs.
- No grab-bag names: `common`, `misc`, `lib`, `utils`, `helpers`, `simple`, `stuff`, `index`
  holding code. An `index.ts` only re-exports a folder's public names.
- A folder is a feature, a layer or a concept; its files don't repeat its name
  (`games/checkers/rules.ts`, not `games/checkers/checkers-rules.ts`).

## Identifiers

- Say what the thing is in the reader's words, not how it's stored or what it used to be: no
  version numbers (`help2`, `v2`), no library history (`fancylib`, `legacy`), no storage
  details (`time_64b`).
- No abbreviations a newcomer has to look up: `docsMarkup`, not `DG`; `settle`, not `ilt`.
  Accepted: `id`, `url`, `db`, `ctx`, `dm`, and Discord's own terms (`guild`, `snowflake`).
- `Id`, `Url`, `Db`, `Dm` in camelCase (`guildId`, `docsUrl`), whatever an outside API calls
  them. Outside shapes keep their own names (`guild_id` in a Discord payload or a column).
- Functions are verbs, values are nouns:
    - `load…` reads from the database or the network (async); `save…` writes.
    - `get…` is not used: a pure lookup is a noun (`prefixOf(guild)`, `ticketConfig(row)`).
    - `create…` builds an object or a resource (`createBot`, `createCtx`, `createBoard`);
      `new…` and `make…` are not used.
    - `is…`/`has…`/`can…` return booleans.
- A feature's exported commands are `commands`; its feature object is the feature's name
  (`tickets`).
- One meaning per name across the repo: two different things never share an exported name
  (`Route`, `Board`, `send`), and one thing never has two names (`CollectOptions` /
  `CollectOpts`).
- A name that stays for compatibility (a stored value, a custom_id prefix, a log field, a URL)
  is a constant whose code name says what it is, with a comment saying why the stored value
  differs. Only that constant spells the old value.

## Comments

- A comment says what the code is for or why it is so, in present tense. History, plan
  phases, "was", "no longer", "renamed from" go in commit messages.
- A file starts with a short comment saying what it holds, if its name doesn't say enough.
