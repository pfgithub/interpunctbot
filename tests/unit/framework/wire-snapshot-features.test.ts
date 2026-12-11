// What the framework sends for settings, autoban and tickets, as Discord's JSON: slash
// registrations, interaction responses, text command replies and the messages and
// channels handlers create. The file snapshot pins it byte for byte, like
// wire-snapshot.test.ts does for autodelete and the test feature.

import * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import type { Runtime } from "../../../src/bot/framework/context";
import { Framework } from "../../../src/bot/framework/framework";
import { wireMessage } from "../../../src/bot/framework/message";
import type { TextMessage } from "../../../src/bot/framework/text";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { guildPayload, memoryElements, role } from "./helpers";
import { Collectors } from "../../../src/bot/framework/events";
import { settings } from "../../../src/bot/features/settings";
import { autoban } from "../../../src/bot/features/autoban";
import { tickets } from "../../../src/bot/features/tickets";

// the guild's row, in memory: what the three features read and write through Database
const rows = new Map<string, Record<string, unknown>>();
const row = (g: string) => {
	let r = rows.get(g);
	if (!r) rows.set(g, (r = {}));
	return r;
};
const ticketGuild = { config: { main: { dm_on_close: true } } as object };
vi.mock("../../../src/Database", () => ({
	default: class {
		constructor(private readonly g: string) {}
		async setPrefix(v: string) {
			row(this.g).prefix = v;
		}
		async setManageBotRole(v: string) {
			row(this.g).managebotrole = v;
		}
		async setCommandErrors(v: string) {
			row(this.g).commandErrors = v;
		}
		async getUnknownCommandMessages() {
			return row(this.g).unknown ?? "admins";
		}
		async setUnknownCommandMessages(v: string) {
			row(this.g).unknown = v;
		}
		async setFunEnabled(v: boolean) {
			row(this.g).fun = v;
		}
		async getAutoban() {
			return (row(this.g).autoban as string[] | undefined) ?? [];
		}
		async setAutoban(v: string[]) {
			row(this.g).autoban = v;
		}
		async updateAutoban(change: (words: string[]) => unknown) {
			const words = [
				...((row(this.g).autoban as string[] | undefined) ?? []),
			];
			const result = change(words);
			row(this.g).autoban = words;
			return result;
		}
		async getTicket() {
			return ticketGuild.config;
		}
		// No ticket write: the change lands on the shared config, then the write fails, so
		// the ticket setting commands pin an internal error (the snapshot was made that way).
		async updateTicket(change: (config: object) => unknown) {
			change(ticketGuild.config);
			throw new TypeError("no ticket write in this test");
		}
		// quickrank isn't set up: new tickets get no Rank button
		async getQuickrank() {
			return {
				nameAlias: {},
				timeAlias: [],
				emojiAlias: {},
				providesAlias: {},
			};
		}
	},
}));
vi.mock("../../../src/bot/features/tickets/legacy", () => ({
	closeForInactivity: async () => {},
	logTicketEvent: async () => {},
}));

const GUILD = "10";
const OWNER = "30";
const MEMBER = "31";
const CHANNEL = "20";
const OTHER = "21";
const CATEGORY = "22";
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
				{ id: CATEGORY, name: "Tickets", type: 4 },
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
				log.push({ send: channelId, body: wireMessage(msg as never) });
				return { id: "999" };
			},
			async react(channelId, messageId, emoji) {
				log.push({ react: [channelId, messageId, emoji] });
			},
			async createChannel(guildId, channel) {
				log.push({ createChannel: [guildId, channel] });
				return { id: "998" };
			},
		},
		elements: ctx.elements,
		docs: {
			page: (path) => ({ usage: "usage of " + path, description: "D" }),
			body: () => undefined,
			commandPath: () => undefined,
			toDiscord: (dg, { slash, prefix }) =>
				`${dg} (${slash ? "slash" : "text"}, ${prefix})`,
		},
		reportError: () => {},
		ownerIds: [],
		usage: { invocation: () => {}, result: () => {}, event: () => {} },
		collectors: new Collectors(),
		schedule: async (...a) => {
			log.push({ schedule: a });
		},
		isScheduled: async () => false,
		now: () => 0,
	};
	const fw = new Framework([settings, autoban, tickets], runtime);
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
	member: {
		user: { id: user, username: "u" + user },
		roles: [],
		permissions: "0",
	},
});

function slashValue(kind: string): {
	option: { type: number; value: string | boolean };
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

describe("what the framework sends for settings, autoban and tickets", () => {
	it("is byte-identical to the snapshot", async () => {
		const { fw, log, interact, text } = await setup();

		log.push({ slash: Object.fromEntries(fw.slashCommands((s) => s)) });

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

		// the ticket button: not set up, set up, and set up with every option
		await interact("create ticket (not set up)", click("CREATETICKET"));
		ticketGuild.config = { main: { category: CATEGORY } };
		await interact("create ticket", click("CREATETICKET", MEMBER));
		ticketGuild.config = {
			main: {
				category: CATEGORY,
				joinmsg: "Welcome {Mention} <@&40> **bold**",
				joinmsgMentions: { users: [], roles: [ROLE], everyone: false },
				ping: "<@&40>",
				pingMentions: { users: [], roles: [ROLE], everyone: false },
				autoclose: 60_000,
				enable_assignment: true,
				logs: { uploads_2: undefined, pretty: OTHER },
			},
		};
		await interact("create ticket (every option)", click("CREATETICKET"));
		await interact("create ticket (DM)", {
			...click("CREATETICKET"),
			guild_id: undefined,
			member: undefined,
			user: { id: OWNER },
		});

		log.push({ rows: Object.fromEntries(rows) });

		await expect(
			JSON.stringify(
				log,
				// permission bits in channel overwrites
				(_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v),
				"\t",
			).replace(
				/error code `[0-9a-z]+`(.*)\*\*Error Code\*\*: `[0-9a-z]+`/g,
				"error code `CODE`$1**Error Code**: `CODE`",
			) + "\n",
		).toMatchFileSnapshot("__snapshots__/wire-features.json");
	});
});
