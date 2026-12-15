// src/bot/framework/{framework,interactions}.ts with a fake runtime: which interactions the
// framework takes, and what it answers and counts when things go wrong.

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	arg,
	command,
	fail,
	none,
	reply,
	route,
	slashGroup,
} from "../../../src/bot/framework";
import type { Runtime } from "../../../src/bot/framework/context";
import { internalErrorText } from "../../../src/bot/framework/errors";
import { Framework } from "../../../src/bot/framework/framework";
import { fakeGuildState, testCtx } from "../test-ctx";
import { memoryElements } from "./helpers";
import {
	Collectors,
	type ReactionCtx,
} from "../../../src/bot/framework/events";

const docs = { usage: "t", description: "T", examples: [] };
const hooked: string[] = [];
const feature = {
	name: "t",
	commands: [
		command({ name: "t ok", docs, args: {}, run: () => reply("fine") }),
		command({ name: "t no", docs, args: {}, run: () => fail("nope") }),
		command({
			name: "t pick",
			docs,
			args: {
				id: arg.word({
					description: "an id",
					autocomplete: async (typed, ctx) => [
						{ name: `${typed} in ${ctx.guild?.id}`, value: typed },
						{ name: " ", value: "skipped: no name" },
					],
				}),
			},
			run: () => reply("picked"),
		}),
		command({
			name: "t secret",
			docs,
			args: {
				id: arg.word({
					description: "an id",
					autocomplete: () => [{ name: "secret", value: "1" }],
				}),
			},
			requires: { runner: ["bot_owner"] },
			run: () => reply("picked"),
		}),
		command({
			name: "t broken",
			docs,
			args: {
				id: arg.word({
					description: "an id",
					autocomplete: () => {
						throw new Error("no rules");
					},
				}),
			},
			run: () => reply("picked"),
		}),
		command({
			name: "t echo",
			docs,
			args: {},
			run: (ctx) =>
				reply(
					`${ctx.textMessage?.content} with ${ctx.textMessage?.attachments.map((a) => a.filename).join()}`,
				),
		}),
		command({
			name: "t whoami",
			docs,
			args: {},
			run: (ctx) =>
				reply(
					`${ctx.user.name ?? "-"} shown as ${ctx.user.displayName ?? "-"}`,
				),
		}),
		command({
			name: "t quiet",
			docs,
			args: {},
			run: () => none,
		}),
		command({
			name: "t boom",
			docs,
			args: {},
			run: () => {
				throw new Error("boom");
			},
		}),
	],
	slashGroups: [slashGroup("t", "T")],
	events: {
		// collects the message's next reactions in the reaction's channel
		async reactionAdd(
			r: d.GatewayMessageReactionAddDispatchData,
			ctx: ReactionCtx,
		) {
			hooked.push(`hook in ${ctx.channelId}`);
			ctx.collect.reactions(r.message_id, {
				on: (e) => void hooked.push(`then ${e.emoji.name ?? ""}`),
			});
			return true;
		},
	},
	routes: [
		route({
			prefix: "TR",
			parse: ([n]) => (n === "1" ? { n } : undefined),
			handle: () => reply("routed"),
		}),
	],
};

async function setup() {
	const reports: unknown[][] = [];
	const counted: string[] = [];
	const ctx = testCtx({ elements: await memoryElements() });
	const runtime: Runtime = {
		guilds: fakeGuildState("100", []),
		settings: () => ctx.guild!.settings,
		discord: ctx.discord,
		elements: ctx.elements,
		docs: {
			page: () => ({ title: "t", usage: "t", description: "T" }),
			body: () => undefined,
			commandPath: () => undefined,
			search: () => [],
			toPlain: (dg: string) => dg,
			notice: () => undefined,
			toDiscord: (dg) => dg,
		},
		reportError: (...args) => reports.push(args),
		ownerIds: [],
		usage: {
			invocation: (kind, name) => counted.push(`${kind}|${name}`),
			result: (kind, name, result) =>
				counted.push(`${kind}|${name}|${result}`),
			event: (metric, key) => counted.push(`${metric}|${key}`),
		},
		collectors: new Collectors(),
		schedule: async () => {},
		isScheduled: async () => false,
		now: () => 0,
	};
	const fw = new Framework([feature], runtime);
	const sent: d.APIInteractionResponse[] = [];
	const responder = () => ({
		sendRaw: async (v: d.APIInteractionResponse) => {
			sent.push(v);
		},
		startAutoDefer: () => {},
		finish: async () => {},
	});
	const handle = async (i: object) => {
		await fw.handleInteraction(i as d.APIInteraction, responder);
	};
	return {
		fw,
		runtime,
		sent,
		sentMessages: ctx.sent,
		reports,
		counted,
		handle,
	};
}

const base = {
	id: "1",
	application_id: "2",
	token: "t",
	version: 1,
	guild_id: "10",
	channel: { id: "20", type: 0 },
	member: { user: { id: "30" }, roles: [], permissions: "0" },
};
const slash = (sub: string) => ({
	...base,
	type: d.InteractionType.ApplicationCommand,
	data: {
		type: 1,
		name: "t",
		options: [{ type: 1, name: sub, options: [] }],
	},
});
const click = (customId: string) => ({
	...base,
	type: d.InteractionType.MessageComponent,
	message: { id: "40" },
	data: { custom_id: customId, component_type: 2 },
});
const textMsg = {
	id: "50",
	channelId: "20",
	guildId: "10",
	authorId: "30",
	roles: [],
	content: "ip!t echo",
	attachments: [{ url: "u", filename: "a.png", contentType: undefined }],
	shouldAlert: () => false,
};
const content = (r: d.APIInteractionResponse) =>
	"data" in r ? (r.data as { content?: string }).content : undefined;

describe("interaction dispatch", () => {
	it("answers every interaction: its handler's answer, or that it is gone", async () => {
		const { handle, sent, counted } = await setup();
		await handle(slash("ok"));
		await handle({ ...slash("ok"), data: { type: 1, name: "ping" } });
		await handle(click("TR|1"));
		await handle(click("GAME|1|TTT|0|x"));
		await handle({
			...click("NOSUCHMODAL|1"),
			type: d.InteractionType.ModalSubmit,
			data: { custom_id: "NOSUCHMODAL|1", components: [] },
		});
		expect(sent.map(content)).toEqual([
			"fine",
			"<:error:0> This command no longer exists. To see the commands, use `/help`.",
			"routed",
			"<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			"<:error:0> This form is out of date. Open it again from its button or command.",
		]);
		// what's gone is counted under "unknown" names, never its own
		expect(
			counted.filter((c) => c.includes("unknown") || c.includes("modal")),
		).toEqual([
			"slash|/unknown",
			"slash|/unknown|ok",
			"component|unknown",
			"component|unknown|ok",
			"component|modal",
			"component|modal|ok",
		]);
	});

	it("answers, and counts each invocation and its result", async () => {
		const { handle, sent, counted } = await setup();
		await handle(slash("ok"));
		await handle(slash("no"));
		await handle(click("TR|1"));
		expect(sent.map(content)).toEqual([
			"fine",
			"<:error:0> nope",
			"routed",
		]);
		expect(counted).toEqual([
			"slash|/t ok",
			"slash|/t ok|ok",
			"slash|/t no",
			"slash|/t no|ok",
			"component|TR",
			"component|TR|ok",
		]);
	});

	it("a reaction hook collects in the reaction's channel", async () => {
		const { fw, runtime } = await setup();
		const r = {
			user_id: "30",
			channel_id: "20",
			message_id: "40",
			guild_id: "10",
			emoji: { id: null, name: "🅰" },
		} as d.GatewayMessageReactionAddDispatchData;
		expect(await fw.reactionHooks(r, "10")).toBe(true);
		runtime.collectors.reactionAdded({
			...r,
			emoji: { id: null, name: "✅" },
		});
		runtime.collectors.reactionAdded({ ...r, message_id: "41" });
		expect(hooked).toEqual(["hook in 20", "then ✅"]);
	});

	it("the user's name and the name the server shows them as", async () => {
		const { handle, sent } = await setup();
		const as = (member: object) =>
			handle({
				...slash("whoami"),
				member: { ...base.member, ...member },
			});
		await as({ user: { id: "30", username: "pfg" } });
		await as({ user: { id: "30", username: "pfg", global_name: "P F G" } });
		await as({
			user: { id: "30", username: "pfg", global_name: "P F G" },
			nick: "boss",
		});
		expect(sent.map(content)).toEqual([
			"pfg shown as pfg",
			"pfg shown as P F G",
			"pfg shown as boss",
		]);
	});

	it("text commands see their message: content and attachments", async () => {
		const { fw, sentMessages } = await setup();
		await fw.runText(fw.textCommand("t echo")!, "", textMsg, "ip!");
		expect(sentMessages.map((m) => m.msg.text?.markdown)).toEqual([
			"<@30>, ip!t echo with a.png",
		]);
	});

	it("a text command answering none doesn't reply", async () => {
		const { fw, sentMessages } = await setup();
		const result = await fw.runText(
			fw.textCommand("t quiet")!,
			"",
			textMsg,
			"ip!",
		);
		expect(result).toBe("ok");
		expect(sentMessages).toEqual([]);
	});

	it("reports what it didn't expect, with a code", async () => {
		const { handle, sent, reports, counted } = await setup();
		await handle(slash("boom"));
		expect(reports).toHaveLength(1);
		const { error_code } = reports[0]![3] as { error_code: string };
		expect(sent.map(content)).toEqual([
			`<:error:0> ${internalErrorText(error_code)}`,
		]);
		expect(reports[0]!.slice(0, 2)).toEqual(["10", "cmd:t boom"]);
		expect(reports[0]![3]).toMatchObject({
			channel_id: "20",
			user_id: "30",
			route: "/t boom",
			error_code: expect.stringMatching(/^[0-9a-z]+$/),
		});
		expect(counted.at(-1)).toBe("slash|/t boom|error");
	});

	it("autocomplete gets the ctx and may be async; its errors are reported, unanswered", async () => {
		const { handle, sent, reports } = await setup();
		const typing = (sub: string) => ({
			...base,
			type: d.InteractionType.ApplicationCommandAutocomplete,
			data: {
				type: 1,
				name: "t",
				options: [
					{
						type: 1,
						name: sub,
						options: [
							{ type: 3, name: "id", value: "4", focused: true },
						],
					},
				],
			},
		});
		await handle(typing("pick"));
		expect(sent).toEqual([
			{ type: 8, data: { choices: [{ name: "4 in 10", value: "4" }] } },
		]);
		// none for someone the command refuses
		await handle(typing("secret"));
		expect(sent.at(-1)).toEqual({ type: 8, data: { choices: [] } });
		await handle(typing("broken"));
		expect(sent).toHaveLength(2);
		expect(reports[0]!.slice(0, 2)).toEqual(["10", "cmd:t broken"]);
		expect(reports[0]![3]).toMatchObject({
			route: "autocomplete /t broken",
		});
	});

	it("stale and unknown custom_ids are no longer active; DMs aren't supported", async () => {
		const { handle, sent } = await setup();
		await handle(click("TR|2"));
		await handle(click("E|GONE|1|0|x"));
		await handle({ ...slash("ok"), guild_id: undefined });
		expect(sent.map(content)).toEqual([
			"<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			"<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			"This only works in a server. Use it in a server channel where I am.",
		]);
	});
});
