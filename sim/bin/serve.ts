// A long-running fake Discord for the NixOS deploy test (nix/tests/deploy.nix): starts it on
// a fixed port, writes its token to a file and keeps serving, so the bot can reconnect after
// every restart a deploy causes.
//
//   node --experimental-transform-types sim/bin/serve.ts <port> <token-file>

import { startFake } from "./start-fake.ts";

const { discord } = await startFake("serve.ts <port> <token-file>");
console.log(`fake Discord on ${discord.apiUrl}`);
discord.on("identify", (d) =>
	console.log("identify, shard", JSON.stringify(d.shard ?? null)),
);
