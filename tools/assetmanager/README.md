# assetmanager

Dev tool (not part of the bot build): renders the game emoji assets under
`assets/` and uploads them as emojis to helper servers, writing
`config/emojis.json`. It shells out to `make` and reads a bot token from
`assets/token`, so it must never ship in `built/`.

Run it from the repository root (its paths are relative to the cwd).
Type-check: `npx tsc -p tools/assetmanager`.
