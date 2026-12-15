// The framework wired to the running bot: guild state, settings, REST (src/transport/discord-rest.ts),
// the elements table, the timed events, the docs registry (src/docs/registry.ts) and the usage
// counters. The bot (src/bot/app.ts) builds it once; features never import this file.

import * as d from "discord-api-types/v10";
import type { DiscordRest } from "../../transport/discord-rest";
import type { GuildState } from "../../transport/guilds";
import type { TimedEvents } from "../../jobs/timed-events";
import type { Collectors } from "./events";
import type { UsageCounter } from "./usage";
import { globalConfig } from "../../config";
import { db } from "../../db/connection";
import { reportError } from "../../observability/report-error";
import { discordErrorCode } from "../../lib/discord-errors";
import {
	DocsRegistry,
	errorDocsPage,
	helpPage,
	topicDocsPage,
	type RegisteredPage,
} from "../../docs/registry";
import { markupToDiscord } from "../../docs/markup/discord";
import { markupToPlain } from "../../docs/markup/plain";
import { HelpIndex } from "../../docs/help-index";
import { logger } from "../../observability/log";
import { FeatureRegistry, type Feature } from "./feature";
import type { Runtime } from "./context";
import { docsCommand } from "./docs";
import { ElementStore } from "./elements";
import { SensitivePictures } from "./sensitive";
import { Framework } from "./framework";
import { createDiscordFacade } from "./discord-facade";
import { env } from "../../env";
import { seededRandom } from "../../lib/seeded-random";

const log = logger("sensitive pictures");

export type FrameworkDeps = {
	rest: DiscordRest;
	guildState: GuildState;
	collectors: Collectors;
	timedEvents: TimedEvents;
	/** the bot process's usage counters (src/observability/command-usage.ts) */
	usage: UsageCounter;
	/** a guild's settings the framework reads (the settings feature's, src/bot/app.ts) */
	settings: Runtime["settings"];
	features: readonly Feature[];
};

/** The framework on the running bot, its docs, and its sensitive picture check. */
export function createFramework({
	rest,
	guildState,
	collectors,
	timedEvents,
	usage,
	settings,
	features,
}: FrameworkDeps): {
	framework: Framework;
	docs: DocsRegistry;
	sensitivePictures: SensitivePictures;
} {
	const registry = new FeatureRegistry(features);
	const docs = createDocs(registry);
	const helpIndex = new HelpIndex(docs);
	/**
	 * The bot's messages with pictures Discord marks as sensitive are deleted (sensitive.ts);
	 * the bot (src/bot/app.ts) passes it the Message Update events.
	 */
	const sensitivePictures = new SensitivePictures(async (channelId, id) => {
		log.warn("deleting a message Discord marked as sensitive", {
			channel: channelId,
			message: id,
		});
		try {
			await rest.call("DELETE /channels/:channel/messages/:message", {
				params: { channel: channelId, message: id },
			});
		} catch (e) {
			// already deleted
			if (discordErrorCode(e) !== d.RESTJSONErrorCodes.UnknownMessage)
				throw e;
		}
	});

	const random = testRandom();
	const runtime: Runtime = {
		...(random && { random }),
		guilds: guildState,
		settings,
		discord: createDiscordFacade(rest, sensitivePictures),
		elements: new ElementStore(db),
		docs: {
			page(path) {
				const page = docs.page(path);
				return (
					page && {
						...page.summaries,
						hidden: page.hidden,
						more: page.more !== undefined,
						panel: page.panel,
						overview: page.overview,
					}
				);
			},
			body: (path) => docs.page(path)?.body,
			commandPath: (name) => docs.commandPath(name),
			notice(name) {
				const cmd = registry.text.get(name.toLowerCase());
				return cmd && "notice" in cmd.docs
					? (ctx) => cmd.run(ctx, {})
					: undefined;
			},
			search: (typed) => helpIndex.search(typed),
			toDiscord: (dg, { slash, prefix }) =>
				markupToDiscord(docs, dg, {
					slash,
					prefix,
					botMention: `<@${guildState.botUserId ?? ""}>`,
				}),
			toPlain: (dg, command) => markupToPlain(docs, dg, command),
		},
		reportError,
		ownerIds: globalConfig.owners,
		usage,
		collectors,
		schedule: (guildId, kind, data, opts) =>
			timedEvents.queue(
				{
					guildId,
					key: opts.key,
					content: {
						kind: "feature",
						event: kind,
						guild: guildId,
						data,
					},
				},
				opts.in,
			),
		isScheduled: (key) => timedEvents.isScheduled(key),
		cancelScheduled: (key) => timedEvents.cancelByKey(key),
		now: () => Date.now(),
		features,
	};

	return {
		framework: new Framework(features, runtime, registry),
		docs,
		sensitivePictures,
	};
}

/**
 * The docs from the framework's registry: pages that aren't commands', then each command's
 * help page, and the commands as the docs describe them.
 */
function createDocs(registry: FeatureRegistry): DocsRegistry {
	const pages: RegisteredPage[] = [];
	for (const page of registry.docsPages.values()) {
		if ("error" in page) pages.push(errorDocsPage(page.path, page.error));
		else pages.push(topicDocsPage(page));
	}
	// a notice documents nothing: it only answers
	const commands = [
		...new Set([...registry.text.values(), ...registry.slash.values()]),
	]
		.filter((cmd) => !("notice" in cmd.docs))
		.map(docsCommand);
	for (const cmd of commands)
		if (cmd.page) pages.push(helpPage(cmd.page, cmd.name));
	const docs = new DocsRegistry(pages, commands);
	// a docs mistake stops the bot at startup, except in production
	if (!env.production) docs.check();
	return docs;
}

/**
 * Under test with INTERPUNCT_TEST_RANDOM_SEED, ctx.random's seeded numbers: each server's
 * from the start of the sequence, so what one example does doesn't depend on another's.
 */
function testRandom(): Runtime["random"] {
	const seed = env.testRandomSeed;
	if (seed === undefined) return undefined;
	const byGuild = new Map<string, () => number>();
	return (guildId) => {
		const key = guildId ?? "";
		let next = byGuild.get(key);
		if (!next) byGuild.set(key, (next = seededRandom(seed)));
		return next();
	};
}
