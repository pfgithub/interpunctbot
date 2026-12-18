# The bot never says "I"

`plans/docs-style.md` and `plans/ux-style.md` rule 12: the bot names itself inter·punct, or leaves itself out where the subject is clear ("Couldn't post in #general."), in docs, replies and error pages.

Still to do: about 160 catalog strings (`src/bot/features/*/strings.en.ts`, `src/bot/framework/strings.en.ts`) say "I", "me" or "my": the error overviews ("I need the Manage Roles permission to do that."), replies, panel text ("A message I post again…"). Rewrite them, then add a check that fails on a first-person word in a catalog string.

Find them with:

```bash
grep -rnE "\b(I|I'm|I'll|I've|I'd|me|my)\b" src/bot/features/*/strings.en.ts src/bot/framework/strings.en.ts
```
