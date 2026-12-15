// Everything the framework sends for the features on it (autodelete and the test feature),
// as Discord's JSON: slash registrations, interaction responses, text command replies and
// the messages handlers send. The file snapshot pins it byte for byte, so a change to the
// message model can't change what existing commands, routes and elements send.

import * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import type { AutodeleteRule } from "../../../src/bot/features/autodelete/storage";
import type { Runtime } from "../../../src/bot/framework/context";
import { Framework } from "../../../src/bot/framework/framework";
import {
	button,
	md,
	mention,
	message,
	modal,
	raw,
	Text,
	wireMessage,
} from "../../../src/bot/framework/message";
import {
	labelled,
	textInput,
	wireModal,
} from "../../../src/bot/framework/modal";
import type { TextMessage } from "../../../src/bot/framework/text";
import { wireView } from "../../../src/bot/framework/view";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { frameworkTest } from "../../fixtures/features/fwtest";
import { autodelete } from "../../../src/bot/features/autodelete";
import { guildPayload, memoryElements, role } from "./helpers";
import { Collectors } from "../../../src/bot/framework/events";

const rules: AutodeleteRule[] = [];
vi.mock("../../../src/bot/features/autodelete/storage", async (original) => ({
	...(await original<object>()),
	loadRules: async () => rules,
	addRule: async (_guild: string, rule: Omit<AutodeleteRule, "id">) => {
		if (rules.length >= 2) return { limit: 2 };
		const id = rules.length + 1;
		rules.push({ ...rule, id } as AutodeleteRule);
		return { id };
	},
	removeRule: async (_guild: string, id: number) => {
		const i = rules.findIndex((r) => r.id === id);
		if (i < 0) return false;
		rules.splice(i, 1);
		return true;
	},
}));

const GUILD = "10";
const OWNER = "30";
const MEMBER = "31";
const CHANNEL = "20";
const OTHER = "21";
const ROLE = "40";

async function setup() {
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
			],
		}),
	]);
	const ctx = testCtx({ elements: await memoryElements(), guilds });
	const runtime: Runtime = {
		guilds,
		settings: () => ctx.guild!.settings,
		discord: {
			...ctx.discord,
			async send(channelId, msg) {
				log.push({ send: channelId, body: wireView(msg) });
				return { id: "999" };
			},
			async edit(channelId, messageId, msg) {
				log.push({
					edit: [channelId, messageId],
					body: wireView(msg, { edit: true }),
				});
			},
			async react(channelId, messageId, emoji) {
				log.push({ react: [channelId, messageId, emoji] });
			},
		},
		elements: ctx.elements,
		docs: {
			page: (path) => ({
				title: path,
				usage: "usage of " + path,
				description: "D",
			}),
			body: () => undefined,
			commandPath: () => undefined,
			search: () => [],
			toDiscord: (dg, { slash, prefix }) =>
				`${dg} (${slash ? "slash" : "text"}, ${prefix})`,
		},
		reportError: () => {},
		ownerIds: [],
		usage: { invocation: () => {}, result: () => {}, event: () => {} },
		collectors: new Collectors(),
		schedule: async () => {},
		isScheduled: async () => false,
		now: () => 0,
	};
	const fw = new Framework([autodelete, frameworkTest], runtime);
	const responder = () => ({
		sendRaw: async (v: d.APIInteractionResponse) => {
			log.push({ respond: v });
		},
		startAutoDefer: () => {},
		finish: async () => {},
	});
	const interact = async (label: string, i: object) => {
		log.push(label);
		const r = fw.handleInteraction(i as d.APIInteraction, responder);
		if (r === false) log.push("(not the framework's)");
		else await r;
	};
	const text = async (
		label: string,
		name: string,
		argText: string,
		opts: { user?: string; alert?: boolean } = {},
	) => {
		log.push(label);
		const msg: TextMessage = {
			id: "50",
			channelId: CHANNEL,
			guildId: GUILD,
			authorId: opts.user ?? OWNER,
			roles: [],
			shouldAlert: () => opts.alert ?? false,
		};
		await fw.runText(fw.textCommand(name)!, argText, msg, "ip!");
	};
	return { fw, log, interact, text };
}

const base = (user = OWNER) => ({
	id: "1",
	application_id: "2",
	token: "t",
	version: 1,
	guild_id: GUILD,
	channel: { id: CHANNEL, type: 0 },
	member: { user: { id: user }, roles: [], permissions: "0" },
});

/** An option for each argument kind, as Discord sends it. */
function slashValue(kind: string): {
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

function textValue(kind: string): string {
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

function slashCommand(
	path: string[],
	options: object[],
	resolved: object,
	user?: string,
) {
	let opts = options;
	for (let i = path.length - 1; i >= 1; i--)
		opts = [
			{
				type: i === path.length - 1 ? 1 : 2,
				name: path[i],
				options: opts,
			},
		];
	return {
		...base(user),
		type: d.InteractionType.ApplicationCommand,
		data: { type: 1, name: path[0], options: opts, resolved },
	};
}

const click = (customId: string, user = OWNER) => ({
	...base(user),
	type: d.InteractionType.MessageComponent,
	message: { id: "60" },
	data: { custom_id: customId, component_type: 2 },
});

const submit = (customId: string, values: string[], onMessage: boolean) => ({
	...base(),
	type: d.InteractionType.ModalSubmit,
	...(onMessage ? { message: { id: "60" } } : {}),
	data: {
		custom_id: customId,
		components: values.map((v, i) => ({
			type: 1,
			components: [{ type: 4, custom_id: "f" + i, value: v }],
		})),
	},
});

type Resp = { respond?: { type: number; data?: Record<string, unknown> } };
function customIds(entry: unknown): string[] {
	const respond = (entry as Resp).respond;
	// messages only (4: reply, 7: update), not a modal's text inputs
	if (respond?.type !== 4 && respond?.type !== 7) return [];
	// every custom_id in the message: legacy rows, or a layout's nested components
	const ids: string[] = [];
	const walk = (v: unknown): void => {
		if (Array.isArray(v)) v.forEach(walk);
		else if (v && typeof v === "object") {
			const o = v as { custom_id?: unknown };
			if (typeof o.custom_id === "string") ids.push(o.custom_id);
			for (const [k, c] of Object.entries(o))
				if (k === "components" || k === "accessory") walk(c);
		}
	};
	walk(respond.data?.components);
	return ids;
}

describe("what the framework sends", () => {
	it("is byte-identical to the snapshot", async () => {
		const { fw, log, interact, text } = await setup();

		log.push({ slash: Object.fromEntries(fw.slashCommands((s) => s)) });

		// every slash command, with an option for each argument, and with none
		for (const [path, cmd] of fw.registry.slash) {
			const options: object[] = [];
			let resolved = {};
			for (const [name, a] of Object.entries(cmd.args)) {
				const v = slashValue(a.kind);
				options.push({ name, ...v.option });
				resolved = { ...resolved, ...v.resolved };
			}
			const words = path.split(" ");
			await interact("/" + path, slashCommand(words, options, resolved));
			if (options.length)
				await interact(
					"/" + path + " (no options)",
					slashCommand(words, [], {}),
				);
			await interact(
				"/" + path + " (as a member)",
				slashCommand(words, options, resolved, MEMBER),
			);
		}

		// every text command (aliases too), with an argument for each, with none, as a
		// member, and with a reply that alerts
		for (const [name, cmd] of fw.registry.text) {
			const args = Object.values(cmd.args)
				.map((a) => textValue(a.kind))
				.join(" ");
			await text("ip!" + name + " " + args, name, args);
			await text("ip!" + name + " (alerting)", name, args, {
				alert: true,
			});
			if (args) await text("ip!" + name + " (no args)", name, "");
			await text("ip!" + name + " (as a member)", name, args, {
				user: MEMBER,
			});
		}

		// the counter element: each of its buttons, the modal and its submit
		await interact("counter", slashCommand(["fwtest", "counter"], [], {}));
		const created = log.at(-1);
		// each button of the latest render (a press that changes the state renders again)
		const latest = () =>
			customIds(log.filter((e) => customIds(e).length).at(-1));
		for (let n = 0; n < customIds(created).length; n++) {
			const id = latest()[n]!;
			await interact("press " + id, click(id));
		}
		const rename = latest().find((id) => id.endsWith("|r"))!;
		await interact("rename", click(rename));
		const modalId = (log.at(-1) as Resp).respond!.data!.custom_id as string;
		await interact("submit rename", submit(modalId, ["Renamed"], true));
		await interact("stale press", click(customIds(created)[0]!));
		await interact("gone", click("E|FWCOUNT|zzz|0|a"));
		await interact("old kind", click("E|NOPE|1|0|a"));
		await interact("bad message", click("E|FWCOUNT|1|0|q"));

		// the route
		await interact("post", click(`#0#FWPOST|${OTHER}`));
		await interact("post as a member", click(`#0#FWPOST|${OTHER}`, MEMBER));
		await interact("post bad", click("FWPOST|x"));

		// autocomplete
		for (const [path, cmd] of fw.registry.slash)
			for (const [name, a] of Object.entries(cmd.args))
				if (a.autocomplete)
					await interact("autocomplete /" + path + " " + name, {
						...slashCommand(
							path.split(" "),
							[{ name, type: 3, value: "1", focused: true }],
							{},
						),
						type: d.InteractionType.ApplicationCommandAutocomplete,
					});

		// a DM
		const {
			guild_id: _g,
			member: _m,
			...dm
		} = slashCommand(
			["fwtest", "echo"],
			[{ name: "word", type: 3, value: "hi" }],
			{},
		);
		await interact("DM", { ...dm, user: { id: OWNER } });

		// what the features above don't use
		log.push({
			messages: [
				message(undefined),
				message(md`*${"<@1> @everyone"}*`),
				message(
					md`${mention({ user: "1", ping: true })} ${mention({ role: "2", ping: true })} ${mention({ user: "3", ping: false })}`,
				),
				message(
					new Text("@everyone", {
						users: [],
						roles: [],
						everyone: true,
					}),
				),
				message(raw("**raw**")),
				message("buttons", [
					[
						button({ label: "a", customId: "A" }),
						button({ label: "b", style: "primary", customId: "B" }),
						button({
							style: "success",
							emoji: "🎉",
							customId: "C",
						}),
						button({
							label: "d",
							style: "danger",
							disabled: true,
							customId: "D",
						}),
						button({ emoji: "<:name:123>", customId: "E" }),
					],
					[
						button({ label: "link", url: "https://example.com" }),
						button({
							emoji: "<a:anim:456>",
							url: "https://example.com/2",
						}),
					],
				]),
			].map(wireMessage),
			modals: [
				modal({
					title: "T",
					customId: "M",
					items: [
						labelled({
							label: "L",
							key: "l",
							input: textInput({}),
						}),
					],
				}),
				modal({
					title: "Every option",
					customId: "M|1",
					items: [
						labelled({
							label: "Short",
							key: "short",
							input: textInput({
								style: "short",
								value: "v",
								placeholder: "p",
								required: true,
								minLength: 1,
								maxLength: 10,
							}),
						}),
						labelled({
							label: "Long",
							key: "long",
							input: textInput({
								style: "paragraph",
								required: false,
							}),
						}),
					],
				}),
			].map(wireModal),
		});

		await expect(
			// error codes are random
			JSON.stringify(log, null, "\t").replace(
				/this code: `[0-9a-z]+`/g,
				"this code: `CODE`",
			) + "\n",
		).toMatchFileSnapshot("__snapshots__/wire.json");
	});
});
