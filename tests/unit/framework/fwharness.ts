// A framework with a fake runtime, for unit tests of what it sends: interaction
// responses (with their files), text command replies and messages handlers send.

import type * as d from "discord-api-types/v10";
import type {
	FetchedMessage,
	Runtime,
} from "../../../src/bot/framework/context";
import type { Feature } from "../../../src/bot/framework/feature";
import { Framework } from "../../../src/bot/framework/framework";
import type { WireFile } from "../../../src/bot/framework/message";
import { wireView, wireViewFiles } from "../../../src/bot/framework/view";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { memoryElements } from "./helpers";
import { Collectors } from "../../../src/bot/framework/events";

export type Sent =
	| { respond: d.APIInteractionResponse; files?: WireFile[] }
	| { send: string; body: unknown; files: WireFile[] }
	| { edit: [string, string]; body: unknown; files: WireFile[] }
	| { react: string }
	| { typing: string }
	| { delete: [string, string[]] };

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
	const runtime: Runtime = {
		guilds: fakeGuildState("100", []),
		settings: () => ctx.guild!.settings,
		discord: {
			...ctx.discord,
			async send(channelId, view) {
				sent.push({
					send: channelId,
					body: wireView(view),
					files: wireViewFiles(view),
				});
				return { id: "999" };
			},
			async edit(channelId, messageId, view) {
				sent.push({
					edit: [channelId, messageId],
					body: wireView(view, { edit: true }),
					files: wireViewFiles(view),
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
		elements: ctx.elements,
		docs: {
			page: () => ({ title: "t", usage: "t", description: "T" }),
			body: () => undefined,
			commandPath: () => undefined,
			search: () => [],
			toDiscord: (dg) => dg,
		},
		reportError: (...args) => reports.push(args),
		ownerIds: [],
		usage: {
			invocation: () => {},
			result: (kind, name, result) =>
				usage.push(`${kind}|${name}|${result}`),
			event: (metric, key) => usage.push(`${metric}|${key}`),
		},
		collectors: new Collectors(),
		schedule: async () => {},
		isScheduled: async () => false,
		now: () => 0,
	};
	const fw = new Framework(features, runtime);
	const responder = () => ({
		sendRaw: async (v: d.APIInteractionResponse, files?: WireFile[]) => {
			sent.push(files ? { respond: v, files } : { respond: v });
		},
		startAutoDefer: () => {},
		finish: async () => {},
	});
	const handle = async (i: object) => {
		const r = fw.handleInteraction(i as d.APIInteraction, responder);
		if (r === false) throw new Error("not the framework's interaction");
		await r;
	};
	const message = {
		id: "50",
		channelId: "20",
		guildId: "10",
		authorId: "30",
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

export const base = {
	id: "1",
	application_id: "2",
	token: "t",
	version: 1,
	guild_id: "10",
	channel: { id: "20", type: 0 },
	member: { user: { id: "30" }, roles: [], permissions: "0" },
};

export const slash = (name: string, options: object[] = []) => ({
	...base,
	type: 2,
	data: { type: 1, name, options },
});

/** A press on a component of a message; `flags`: the message's (32768: components v2). */
export const press = (
	customId: string,
	opts: {
		values?: string[];
		resolved?: object;
		flags?: number;
		type?: number;
	} = {},
) => ({
	...base,
	type: 3,
	message: { id: "40", flags: opts.flags ?? 0 },
	data: {
		custom_id: customId,
		component_type: opts.type ?? (opts.values ? 3 : 2),
		...(opts.values ? { values: opts.values } : {}),
		...(opts.resolved ? { resolved: opts.resolved } : {}),
	},
});
