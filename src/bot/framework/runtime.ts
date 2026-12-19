// The framework wired to the running bot: guild state, settings, REST (src/transport/discord-rest.ts),
// the elements table, the timed events, the docs registry (src/bot/framework/docs/registry.ts) and the usage
// counters. The bot (src/bot/app.ts) builds it once; features never import this file.

import { closestName } from "../../lib/closest";
import type { DiscordRest } from "../../transport/discord-rest";
import type { GuildState } from "../../transport/guilds";
import type { TimedEvents } from "../../jobs/timed-events";
import type { Collectors } from "./events";
import type { UsageCounter } from "./usage";
import { globalConfig } from "../../config";
import { db } from "../../db/connection";
import { reportError } from "../../observability/report-error";
import {
	DocsRegistry,
	errorDocsPage,
	helpPage,
	topicDocsPage,
	type RegisteredPage,
} from "./docs/registry";
import { toDiscord, toPlain } from "./docs/helpers";
import { HelpIndex } from "./docs/help-index";
import {
	FeatureRegistry,
	localizeErrorPage,
	localizeTopicPage,
	type Feature,
} from "./feature";
import type { Runtime } from "./context";
import { localize, type Catalog, plainOf } from "./i18n";
import { docsCommand } from "./docs/command-docs";
import { ElementStore } from "./elements/store";
import { SensitivePictures } from "./sensitive";
import { wireView } from "./view";
import { Framework } from "./framework";
import { createDiscordFacade } from "./discord-facade";
import { env } from "../../env";
import { guildSettings } from "./guild-settings";
import { seededRandom } from "../../lib/seeded-random";

export type FrameworkDeps = {
	rest: DiscordRest;
	guildState: GuildState;
	collectors: Collectors;
	timedEvents: TimedEvents;
	/** the bot process's usage counters (src/observability/command-usage.ts) */
	usage: UsageCounter;
	features: readonly Feature[];
	/** the catalog of a Discord locale (src/bot/catalogs.ts) */
	catalog: (locale: string | undefined) => Catalog;
};

/** The framework on the running bot, its docs, and its sensitive picture check. */
export function createFramework({
	rest,
	guildState,
	collectors,
	timedEvents,
	usage,
	features,
	catalog,
}: FrameworkDeps): {
	framework: Framework;
	docs: DocsRegistry;
	sensitivePictures: SensitivePictures;
} {
	const registry = new FeatureRegistry(features);
	const docs = createDocs(registry, catalog(undefined));
	const helpIndex = new HelpIndex(docs);
	/**
	 * The bot's messages with pictures Discord marks as sensitive are deleted (sensitive.ts);
	 * the bot (src/bot/app.ts) passes it the Message Update events.
	 */
	const sensitivePictures = new SensitivePictures(
		catalog(undefined),
		async (channelId, id) => {
			await rest.call("DELETE /channels/:channel/messages/:message", {
				params: { channel: channelId, message: id },
			});
		},
		Date.now,
		async (channelId, id, view, keep) => {
			await rest.call("PATCH /channels/:channel/messages/:message", {
				params: { channel: channelId, message: id },
				body: {
					...wireView(view, { edit: true }),
					attachments: keep.map((a) => ({ id: a })),
				},
			});
		},
	);

	// the text names a "Did you mean" may suggest: those of commands with a help page
	// help shows (not a hidden one, nor a notice of an old command)
	let textNames: string[] | undefined;
	const shownTextNames = () =>
		(textNames ??= [...registry.text.keys()].filter((name) => {
			const path = docs.commandPath(name);
			const page = path === undefined ? undefined : docs.page(path);
			return page !== undefined && !page.hidden;
		}));

	const random = testRandom();
	const runtime: Runtime = {
		...(random && { random }),
		catalog,
		guilds: guildState,
		settings: guildSettings,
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
			closestCommand: (typed) => closestName(typed, shownTextNames()),
			notice(name) {
				const cmd = registry.text.get(name.toLowerCase());
				return cmd && "notice" in cmd.docs
					? (ctx) => cmd.run(ctx, {})
					: undefined;
			},
			search: (typed) => helpIndex.search(typed),
			toDiscord: (text, { slash, prefix }) =>
				toDiscord(docs, text, {
					slash,
					prefix,
					botMention: `<@${guildState.botUserId ?? ""}>`,
				}),
			toPlain: (text, command) => toPlain(docs, text, command),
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
		async findScheduled(guildId, keyPrefix) {
			const found = await timedEvents.pendingWithKey(guildId, keyPrefix);
			return found.flatMap(({ key, due, content }) =>
				content.kind === "feature"
					? [{ key, due, kind: content.event, data: content.data }]
					: [],
			);
		},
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
function createDocs(registry: FeatureRegistry, t: Catalog): DocsRegistry {
	const pages: RegisteredPage[] = [];
	for (const page of registry.docsPages.values()) {
		if ("error" in page)
			pages.push(
				errorDocsPage(page.path, localizeErrorPage(page.error, t), t),
			);
		else pages.push(topicDocsPage(localizeTopicPage(page, t)));
	}
	// a notice documents nothing: it only answers
	const commands = [
		...new Set([...registry.text.values(), ...registry.slash.values()]),
	]
		.filter((cmd) => !("notice" in cmd.docs))
		.map((cmd) => docsCommand(cmd, t));
	for (const cmd of commands)
		if (cmd.page) pages.push(helpPage(cmd.page, cmd.name, t));
	const docs = new DocsRegistry(
		t,
		pages,
		commands,
		registry.settingsAreas.map((a) => ({
			id: a.id,
			name: plainOf(localize(a.name, t)),
		})),
	);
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
