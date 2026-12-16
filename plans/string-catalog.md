# A string catalog (not decided)

An option, not a decision. The bot's user-facing strings would move out of the code into
catalog files, and the code would refer to them by key. Today the string review
(`plans/string-review.md`) finds the strings in the code instead, and the recording build
marks them so it knows which string each part of a message is. That covers the review
without changing how strings are written.

If the bot is ever translated, this is needed anyway: a translation needs every string under
a stable key, with its values named, in a file a translator can work on. Until then, it is
worth doing only if the extraction and marks get in the way.

## What it would look like

- One catalog file per feature, next to its code (`src/bot/features/tickets/strings.ts`),
  holding each string under a key with its values named:

    ```ts
    export const strings = {
    	closed: "{who} closed this ticket.",
    	closeConfirm: "Close this ticket? Its channel is deleted {when}.",
    } as const;
    ```

- The code asks for a string by key and gives the values by name:
  `t(tickets.closed, { who: mention(user) })`. TypeScript checks that the values given
  match the string's `{…}` names, so a string's text can be rewritten freely, its values
  reordered, without touching the code.
- `t()` is the one place a string goes from the catalog into a message. In the recording
  build it adds the key as the mark, with no compiler transform.
- Slash command and option descriptions, button labels and form titles go through `t()` too.

## What changes for the string review

- A string's id is its key (`tickets.closed`), not a hash of its text. An approval is
  `key + text`: editing the text still needs a new approval, but the review knows which
  string it replaces exactly, without guessing by similarity.
- The extractor isn't needed: the catalog is the list of strings. Strings written in the code
  outside a catalog would be caught by a lint rule (a string literal passed to a reply,
  `fail()`, `label:`, …), like the extractor's rules today but as errors.
- The review page saves into the catalog file instead of rewriting code.

## Cost

- Every one of the ~1400 strings moves into a catalog and gets a key, and each place that
  uses one is rewritten. That's a few thousand lines changed across every feature, in a
  bot whose strings are still being rewritten.
- Reading the code gets worse: a reply shows `t(tickets.closeConfirm, …)` instead of its
  text. Editors can show the text on hover, but a diff doesn't.
- A sentence built from pieces can stay as pieces (each its own key), or become one string
  with values. Choosing which is part of the move.

## If we do it

1. Add `t()`, the catalog type with named values, and the lint rule (as a warning).
2. Move one feature at a time, keeping the review working for both kinds of string: the
   extractor skips catalog files and the catalog adds its keys to the list.
3. When every feature has moved, make the lint rule an error and remove the extractor and
   the recording transform.
4. Translation would then add a catalog per language, keyed the same way, with the English
   one as the fallback.
