// A long-running fake Discord for the NixOS deploy test (nix/tests/deploy.nix): starts it on
// a fixed port, writes its token to a file and keeps serving, so the bot can reconnect after
// every restart a deploy causes.
//
//   node --experimental-transform-types tests/harness/fake-discord-serve.ts <port> <token-file>

import fs from "node:fs";
import { FakeDiscord } from "./fake-discord.ts";

const [port, tokenFile] = process.argv.slice(2);
if (!port || !tokenFile) {
	console.error("usage: fake-discord-serve.ts <port> <token-file>");
	process.exit(2);
}
const discord = await FakeDiscord.start(+port);
fs.writeFileSync(tokenFile + ".tmp", discord.token + "\n");
fs.renameSync(tokenFile + ".tmp", tokenFile);
console.log(`fake Discord on ${discord.apiUrl}`);
discord.on("identify", (d) =>
	console.log("identify, shard", JSON.stringify(d.shard ?? null)),
);
