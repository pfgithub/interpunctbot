// The wire snapshot tests' guild and framework: guild 10 with a Helpers role, an
// administrator bot and channels #general and #other, a framework on given features that logs
// what it sends, and an argument value of each kind as a slash option and as text.

import * as d from "discord-api-types/v10";
import type { Runtime } from "../../../src/bot/framework/context";
import type { Feature } from "../../../src/bot/framework/feature";
import { Framework } from "../../../src/bot/framework/framework";
import type { TextMessage } from "../../../src/bot/framework/text";
import { fakeRuntime } from "./framework-harness";
import { guildPayload, role } from "./guild-payload";
import { asChannelId, asGuildId, asMessageId, asUserId } from "./ids";
import { memoryElements } from "./memory-db";
import { fakeDocs, fakeGuildState, testCtx } from "./test-ctx";
import { render, str } from "../../../src/bot/framework/text-tree";

const GUILD = "10";
export const OWNER = "30";
export const MEMBER = "31";
const CHANNEL = "20";
export const OTHER = "21";
export const ROLE = "40";

/**
 * A framework on `features` in the guild (with `channels` added to it) whose interaction
 * responses go to `log`; `runtime` gives the Discord calls and scheduling the test logs.
 * `interact` and `text` log their label, then run an interaction or a text command.
 */
export async function wireHarness(
	features: Feature[],
	opts: {
		channels?: { id: string; name: string; type?: number }[];
		runtime: (
			log: unknown[],
		) => Pick<
			NonNullable<Parameters<typeof fakeRuntime>[1]>,
			"discord" | "schedule"
		>;
	},
) {
	const log: unknown[] = [];
	const guilds = fakeGuildState("100", [
		guildPayload({
			id: GUILD,
			ownerId: OWNER,
			roles: [
				role(GUILD, "@everyone", 0, 0n),
				role(ROLE, "Helpers", 1, 0n),
				role("41", "Bot", 2, d.PermissionFlagsBits.Administrator),
			],
			botRoles: ["41"],
			channels: [
				{ id: CHANNEL, name: "general" },
				{ id: OTHER, name: "other" },
				...(opts.channels ?? []),
			],
		}),
	]);
	const ctx = testCtx({ elements: await memoryElements(), guilds });
	const runtime: Runtime = fakeRuntime(ctx, {
		guilds,
		...opts.runtime(log),
		// /settings lists the settings areas of these features only
		features,
		docs: fakeDocs({
			page: (path) => ({
				title: str(path),
				usage: str("usage of " + path),
				description: str("D"),
			}),
			toDiscord: (text, { slash, prefix }) =>
				str(`${render(text)} (${slash ? "slash" : "text"}, ${prefix})`),
		}),
	});
	const fw = new Framework(features, runtime);
	const responder = () => ({
		sendRaw: async (v: d.APIInteractionResponse) => {
			log.push({ respond: v });
			return undefined;
		},
		startAutoDefer: () => {},
		finish: async () => {},
	});
	const interact = async (label: string, i: object) => {
		log.push(label);
		await fw.handleInteraction(i as d.APIInteraction, responder());
	};
	const text = async (
		label: string,
		name: string,
		argText: string,
		textOpts: { user?: string; alert?: boolean } = {},
	) => {
		log.push(label);
		const msg: TextMessage = {
			id: asMessageId("50"),
			channelId: asChannelId(CHANNEL),
			guildId: asGuildId(GUILD),
			authorId: asUserId(textOpts.user ?? OWNER),
			roles: [],
			shouldAlert: () => textOpts.alert ?? false,
		};
		await fw.runText(fw.textCommand(name)!, argText, msg, "ip!");
	};
	return { fw, log, interact, text };
}

/** An option for each argument kind, as Discord sends it. */
export function slashValue(kind: string): {
	option: { type: number; value: string };
	resolved?: object;
} {
	switch (kind) {
		case "channel":
			return {
				option: { type: 7, value: OTHER },
				resolved: {
					channels: {
						[OTHER]: { id: OTHER, type: 0, name: "other" },
					},
				},
			};
		case "role":
			return {
				option: { type: 8, value: ROLE },
				resolved: { roles: { [ROLE]: { id: ROLE, name: "Helpers" } } },
			};
		case "user":
			return { option: { type: 6, value: MEMBER } };
		case "duration":
			return { option: { type: 3, value: "1h 30min" } };
		default:
			return { option: { type: 3, value: "1" } };
	}
}

/** A text argument for each argument kind. */
export function textValue(kind: string): string {
	switch (kind) {
		case "channel":
			return `<#${OTHER}>`;
		case "role":
			return "Helpers";
		case "user":
			return `<@${MEMBER}>`;
		case "duration":
			return "1h 30min";
		case "tagged": // autodelete add's kind of rule
			return `channel <#${OTHER}>`;
		default:
			return "1";
	}
}
