// Standalone smoke test for a deployed bot (used by the NixOS VM test, nix/tests/vm.nix,
// and nix/tests/local-smoke.sh). Starts the fake Discord on a fixed port, writes its token
// to a file, then waits for a bot to connect and checks that it answers `ip!help`.
//
//   node --experimental-transform-types tests/harness/smoke.ts <port> <token-file> [timeout-s]
//
// Start the bot with DISCORD_API_URL=http://127.0.0.1:<port>/api and the token from the
// file. Exits 0 when the bot answered, 1 on timeout.

import fs from "node:fs";
import { FakeDiscord } from "./fake-discord.ts";

const [port, tokenFile, timeoutS = "120"] = process.argv.slice(2);
if (!port || !tokenFile) {
	console.error("usage: smoke.ts <port> <token-file> [timeout-s]");
	process.exit(2);
}

const timer = setTimeout(() => {
	console.error(`smoke: no answer within ${timeoutS}s`);
	process.exit(1);
}, +timeoutS * 1000);

const discord = await FakeDiscord.start(+port);
fs.writeFileSync(tokenFile, discord.token + "\n");
console.log(
	`smoke: fake Discord on ${discord.apiUrl}, waiting for the bot to identify`,
);

await new Promise<void>((resolve) => {
	if (discord.lastIdentify) resolve();
	else discord.once("identify", () => resolve());
});
console.log(
	"smoke: bot identified, shard",
	JSON.stringify(discord.lastIdentify!.shard ?? null),
);
// with several shards, wait for all of them (identifies are 5 s apart)
const shardCount: number = discord.lastIdentify!.shard?.[1] ?? 1;
while (discord.identifies.length < shardCount)
	await new Promise((r) => discord.once("identify", r));
console.log(`smoke: all ${shardCount} shard(s) identified`);

const guild = discord.createGuild();
const general = guild.addChannel("general");
const member = discord.createUser("member");
guild.addMember(member);
discord.deliverGuild(guild);

// a deployed bot sends no test events, so nothing says when it has read GUILD_CREATE: ask
// again until it answers (the overall timer above ends the wait)
const ASK_AGAIN_MS = 2000;
let reply: Awaited<ReturnType<typeof discord.waitForBotMessage>> | undefined;
while (!reply) {
	const start = discord.mark();
	discord.userSends(general, member, "ip!help");
	reply = await discord
		.waitForBotMessage(general, { after: start, timeout: ASK_AGAIN_MS })
		.catch(() => undefined);
}
console.log(
	"smoke: bot answered ip!help:",
	JSON.stringify(discord.redact(reply.body?.content ?? "")).slice(0, 200),
);
clearTimeout(timer);
await discord.stop();
process.exit(0);
