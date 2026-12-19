// The framework's unit-test harness: fakeRuntime builds the Runtime every framework test
// needs (a fake guild state, settings, docs, elements in memory, no-op scheduling), with
// overrides for what a test records; fwHarness is a framework on it that records what it
// sends: interaction responses (with their files), text command replies and messages
// handlers send.

import type * as d from "discord-api-types/v10";
import type {
	DiscordFacade,
	DocsLookup,
	FetchedMessage,
	GuildLookup,
	Runtime,
} from "../../../src/bot/framework/context";
import type { Feature } from "../../../src/bot/framework/feature";
import { Framework } from "../../../src/bot/framework/framework";
import type { WireFile } from "../../../src/bot/framework/message";
import { wireView } from "../../../src/bot/framework/view";
import { wireFiles } from "../../../src/bot/framework/message";
import { fakeDocs, fakeGuildState, testCtx, type TestCtx } from "./test-ctx";
import { memoryElements } from "./memory-db";
import { catalogFor } from "../../../src/bot/catalogs";
import { Collectors } from "../../../src/bot/framework/events";
import { asChannelId, asGuildId, asMessageId, asUserId } from "./ids";
import { str } from "../../../src/bot/framework/text-tree";

type Sent =
	| { respond: d.APIInteractionResponse; files?: WireFile[] }
	| { send: string; body: unknown; files: WireFile[] }
	| { edit: [string, string]; body: unknown; files: WireFile[] }
	| { react: string }
	| { typing: string }
	| { delete: [string, string[]] };

/**
 * A Runtime over `ctx` (a testCtx): its guild state (or `guilds`), settings, Discord calls
 * (with `discord` replacing some), docs (or `docs`) and elements, with no reports, usage or
 * scheduling unless given.
 */
export function fakeRuntime(
	ctx: TestCtx,
	opts: {
		guilds?: GuildLookup;
		discord?: Partial<DiscordFacade>;
		docs?: DocsLookup;
		reportError?: Runtime["reportError"];
		usage?: Partial<Runtime["usage"]>;
		schedule?: Runtime["schedule"];
		/** the features ctx.features asks */
		features?: readonly Feature[];
	} = {},
): Runtime {
	return {
		catalog: catalogFor,
		guilds: opts.guilds ?? fakeGuildState("100", []),
		settings: () => ctx.guild!.settings,
		discord: { ...ctx.discord, ...opts.discord },
		elements: ctx.elements,
		docs:
			opts.docs ??
			fakeDocs({
				page: () => ({
					title: str("t"),
					usage: str("t"),
					description: str("T"),
				}),
			}),
		reportError: opts.reportError ?? (() => {}),
		ownerIds: [],
		usage: {
			invocation: () => {},
			result: () => {},
			event: () => {},
			...opts.usage,
		},
		collectors: new Collectors(),
		schedule: opts.schedule ?? (async () => {}),
		isScheduled: async () => false,
		findScheduled: async () => [],
		cancelScheduled: async () => {},
		now: () => 0,
		features: opts.features ?? [],
	};
}

export async function fwHarness(
	features: Feature[],
	/** what discord.fetchMessage finds */
	messages: FetchedMessage[] = [],
) {
	const sent: Sent[] = [];
	const reports: unknown[][] = [];
	const usage: string[] = [];
	const ctx = testCtx({
		elements: await memoryElements(),
		fetchable: messages,
	});
	const runtime = fakeRuntime(ctx, {
		features,
		discord: {
			async send(channelId, view) {
				sent.push({
					send: channelId,
					body: wireView(view),
					files: wireFiles(view),
				});
				return { id: asMessageId("999") };
			},
			async edit(channelId, messageId, view) {
				sent.push({
					edit: [channelId, messageId],
					body: wireView(view, { edit: true }),
					files: wireFiles(view),
				});
			},
			async react(_channelId, _messageId, emoji) {
				sent.push({ react: emoji });
			},
			async typing(channelId) {
				sent.push({ typing: channelId });
			},
			async deleteMessages(channelId, messageIds) {
				sent.push({ delete: [channelId, [...messageIds]] });
			},
		},
		reportError: (...args) => reports.push(args),
		usage: {
			result: (kind, name, result) =>
				usage.push(`${kind}|${name}|${result}`),
			event: (metric, key) => usage.push(`${metric}|${key}`),
		},
	});
	const fw = new Framework(features, runtime);
	const responder = () => ({
		sendRaw: async (v: d.APIInteractionResponse, files?: WireFile[]) => {
			sent.push(files ? { respond: v, files } : { respond: v });
			return undefined;
		},
		startAutoDefer: () => {},
		finish: async () => {},
	});
	const handle = async (i: object) => {
		await fw.handleInteraction(i as d.APIInteraction, responder());
	};
	const message = {
		id: asMessageId("50"),
		channelId: asChannelId("20"),
		guildId: asGuildId("10"),
		authorId: asUserId("30"),
		roles: [],
		shouldAlert: () => false,
	};
	const text = async (name: string, argText = "") => {
		await fw.runText(fw.textCommand(name)!, argText, message, "ip!");
	};
	/** text no command matched, for the features' text fallbacks */
	const fallback = (commandText: string) =>
		fw.runTextFallback(commandText, message);
	return {
		fw,
		sent,
		reports,
		usage,
		handle,
		text,
		fallback,
		elements: ctx.elements,
	};
}
