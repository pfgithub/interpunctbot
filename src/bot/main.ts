// A bot process: the bot (./app.ts), and alongside it the bot's emojis' ids
// (src/bot/framework/app-emojis.ts), which its messages use once they're read; the bot
// doesn't wait for them. Tests, the demo and --gen-docs don't read them.
//
// --gen-docs [dir]: build the bot without connecting it, write the website's pages (default
// dir: website) and exit.
//
// INTERPUNCT_EXTRA_FEATURES (tests and the demo only, NODE_ENV=test): built modules, separated
// like PATH, each exporting `extendFeatures(features) → features`; the bot's feature list
// goes through each in turn. The tests' features (tests/fixtures/features) and the UX
// samples (demo/features/ux-samples) come in this way, so the bot itself has neither.

import { loadAppEmojis } from "./framework/app-emojis";
import { createBot, startBot } from "./app";
import type { Feature } from "./framework/feature";
import { createRest } from "../transport/edge-rest";
import { botProcess, isFirstProcess } from "../transport/bot-process";
import { DiscordRest } from "../transport/discord-rest";
import { logger, setLogProcess } from "../observability/log";
import { env } from "../env";

// before anything logs: every line of this process says which it is
setLogProcess(String(botProcess().index));
const log = logger("bot");

const genDocs = process.argv.includes("--gen-docs");
const skipAppEmojis = env.test || genDocs;

async function main(): Promise<void> {
	if (!skipAppEmojis)
		// logs its own failures
		void loadAppEmojis(new DiscordRest(createRest()), {
			sync: isFirstProcess(),
		});
	const bot = createBot({ extendFeatures: extraFeatures() });
	if (!genDocs) return startBot(bot);
	log.info("generating docs");
	const arg = process.argv[process.argv.indexOf("--gen-docs") + 1];
	const out = arg && !arg.startsWith("-") ? arg : "website";
	const { generateSite } = await import("./site/sitegen");
	await generateSite(out, bot.docs, bot.slashCommands);
	process.exit(0);
}

type Extend = (features: Feature[]) => Feature[];

/** The extra features' `extendFeatures`, one after another; undefined without any. */
function extraFeatures(): Extend | undefined {
	const modules = env.extraFeatures;
	if (!modules.length) return undefined;
	if (!env.test)
		throw new Error(
			"INTERPUNCT_EXTRA_FEATURES is only for tests and the demo",
		);
	const extenders = modules.map((file) => {
		// eslint-disable-next-line @typescript-eslint/no-require-imports -- a module named at run time
		const mod = require(file) as { extendFeatures?: Extend };
		if (typeof mod.extendFeatures !== "function")
			throw new Error(`${file} exports no extendFeatures`);
		return mod.extendFeatures;
	});
	return (features) =>
		extenders.reduce((all, extend) => extend(all), features);
}

main().catch((e: unknown) => {
	log.error("could not start", { err: e });
	process.exit(1);
});
