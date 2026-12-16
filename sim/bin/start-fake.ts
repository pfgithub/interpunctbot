// What smoke.ts and serve.ts share: their command line (`<port> <token-file>`, then their
// own arguments), and a fake Discord started on that port with its token in the file. The
// file is written whole (a temporary file renamed), so whoever waits for it never reads half
// a token.

import fs from "node:fs";
import { FakeDiscord } from "../fake-discord.ts";

/**
 * Starts the fake Discord on the port the command line names and writes its token to the
 * file it names; `usage` is printed (exit 2) when either is missing. Resolves with the
 * fake and the arguments after those two.
 */
export async function startFake(
	usage: string,
): Promise<{ discord: FakeDiscord; rest: string[] }> {
	const [port, tokenFile, ...rest] = process.argv.slice(2);
	if (!port || !tokenFile) {
		console.error("usage: " + usage);
		process.exit(2);
	}
	const discord = await FakeDiscord.start(+port);
	fs.writeFileSync(tokenFile + ".tmp", discord.token + "\n");
	fs.renameSync(tokenFile + ".tmp", tokenFile);
	return { discord, rest };
}
