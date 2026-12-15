// A bot process: first the bot's emojis (src/bot/app-emojis.ts), whose ids the features use as
// they load, then the bot (./app.ts). Tests, the demo and --gen-docs don't read them.
//
// --gen-docs [dir]: build the bot without connecting it, write the website's pages (default
// dir: website) and exit.

import { loadAppEmojis } from "./app-emojis";
import { createRest, isFirstProcess } from "../transport/edge-client";
import { log } from "../observability/log";
import { env } from "../env";

const genDocs = process.argv.includes("--gen-docs");
const skip = env.test || genDocs;

async function main(): Promise<void> {
	if (!skip) await loadAppEmojis(createRest(), isFirstProcess());
	// the features read the emojis on import
	const { createBot, startBot } = await import("./app");
	const bot = createBot();
	if (!genDocs) return startBot(bot);
	log.info("Generating docs now");
	const arg = process.argv[process.argv.indexOf("--gen-docs") + 1];
	const out = arg && !arg.startsWith("-") ? arg : "website";
	const { generateSite } = await import("../docs/sitegen");
	await generateSite(out);
	process.exit(0);
}

main().catch((e: unknown) => {
	log.error("the bot could not start", { err: e });
	process.exit(1);
});
