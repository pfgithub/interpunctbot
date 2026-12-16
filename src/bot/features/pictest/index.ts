// Test-only commands for pictures in messages: what Discord does with a picture's web
// address in a components v2 message, signed attachment links (ex/is/hm), refreshing them,
// a modal's file upload, and the content scanning attachment flags. For trying things out
// with a testing bot, never for users: registered only when INTERPUNCT_PICTURE_TESTS=1
// (src/bot/features/list.ts; the edge then also allows POST /attachments/refresh-urls),
// and only the bot's owners (config.json "owners") can run them.
//
// They talk to Discord directly (the bot's REST client and gateway events, which the bot
// passes in: src/bot/app.ts) so that what they show is exactly what Discord sent back.
//
// links.ts reads signed links, message-pictures.ts describes what a message holds,
// watch.ts reports on watched messages and channels, posting.ts posts pictures and
// refreshes links, commands.ts and upload.ts are the commands.

import type { DiscordRest } from "../../../transport/discord-rest";
import type { Core } from "../../../transport/core";
import { slashGroup, type Feature } from "../../framework";
import {
	flagsCommand,
	linkCommand,
	refreshCommand,
	watchCommand,
} from "./commands";
import { uploadTest } from "./upload";
import { createWatches } from "./watch";

/** The picture tests, on the bot's own REST client and gateway events. */
export function pictest({
	core,
	rest,
}: {
	core: Core;
	rest: DiscordRest;
}): Feature {
	const watches = createWatches(core, rest);
	const link = linkCommand(rest, watches);
	const refresh = refreshCommand(rest);
	const upload = uploadTest(rest, watches, { link, refresh });
	return {
		name: "pictest",
		commands: [
			link,
			refresh,
			...upload.commands,
			flagsCommand(rest, watches),
			watchCommand(watches),
		],
		slashGroups: [
			slashGroup("pictest", "Picture tests (testing bot only)"),
		],
		routes: upload.routes,
	};
}
