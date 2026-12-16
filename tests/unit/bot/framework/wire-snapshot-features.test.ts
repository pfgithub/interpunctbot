// What the framework sends for settings, autoban and tickets, as Discord's JSON: slash
// registrations, interaction responses, text command replies and the messages and
// channels handlers create. The file snapshot pins it byte for byte, like
// wire-snapshot.test.ts does for autodelete and the test feature.

import { compactJson } from "../../../harness/wire";
import * as d from "discord-api-types/v10";
import { describe, expect, it, vi } from "vitest";
import { wireMessage } from "../../../../src/bot/framework/message";
import { settings } from "../../../../src/bot/features/settings";
import { autoban } from "../../../../src/bot/features/autoban";
import { tickets } from "../../../../src/bot/features/tickets";
import { asChannelId, asMessageId } from "../../helpers/ids";
import {
	press,
	slashCommand as slashCommandFrom,
} from "../../helpers/interactions";
import {
	MEMBER,
	OTHER,
	OWNER,
	ROLE,
	slashValue,
	textValue,
	wireHarness,
} from "../../helpers/wire-harness";

// the guild's row, in memory: what the three features read and write through GuildRow
const rows = new Map<string, Map<string, unknown>>();
const row = (g: string) => {
	let r = rows.get(g);
	if (!r) rows.set(g, (r = new Map()));
	return r;
};
const ticketGuild = { config: { dmOnClose: true } as object };
// The guild's row in memory; the ticket settings live in the shared config (the button tests
// below set it), and quickrank isn't set up (new tickets get no Rank button).
vi.mock("../../../../src/db/guild-row", async (actual) => ({
	...(await actual<object>()),
	GuildRow: class {
		constructor(private readonly g: string) {}
		async load(name: string) {
			if (name === "ticket") return JSON.stringify(ticketGuild.config);
			return row(this.g).get(name);
		}
		async save(name: string, value: unknown) {
			if (name === "ticket")
				ticketGuild.config = JSON.parse(value as string);
			else row(this.g).set(name, value);
		}
		async saveJson(name: string, value: unknown) {
			await this.save(
				name,
				value == null ? undefined : JSON.stringify(value),
			);
		}
		async updateJson(
			name: string,
			read: (stored: unknown) => unknown,
			change: (value: unknown) => unknown,
		) {
			const value = read(await this.load(name));
			const result = change(value);
			await this.save(name, JSON.stringify(value));
			return result;
		}
	},
}));

const CATEGORY = "22";

async function setup() {
	return wireHarness([settings, autoban, tickets], {
		channels: [{ id: CATEGORY, name: "Tickets", type: 4 }],
		runtime: (log) => ({
			discord: {
				async send(channelId, msg) {
					log.push({
						send: channelId,
						body: wireMessage(msg as never),
					});
					return { id: asMessageId("999") };
				},
				async react(channelId, messageId, emoji) {
					log.push({ react: [channelId, messageId, emoji] });
				},
				async createChannel(guildId, channel) {
					log.push({ createChannel: [guildId, channel] });
					return { id: asChannelId("998") };
				},
			},
			schedule: async (...a) => {
				log.push({ schedule: a });
			},
		}),
	});
}

/** members' usernames are "u" and their id */
const from = (user: string) => ({ user, username: "u" + user });

const slashCommand = (
	path: string[],
	options: object[],
	resolved: object,
	user = OWNER,
) => slashCommandFrom(path, options, resolved, from(user));

const click = (customId: string, user = OWNER) =>
	press(customId, { messageId: "60", from: from(user) });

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
		ticketGuild.config = { category: CATEGORY };
		await interact("create ticket", click("CREATETICKET", MEMBER));
		ticketGuild.config = {
			category: CATEGORY,
			welcome: "Welcome {Mention} <@&40> **bold**",
			welcomeMentions: { parse: [], users: [], roles: [ROLE] },
			ping: "<@&40>",
			pingMentions: { parse: [], users: [], roles: [ROLE] },
			autoclose: 60_000,
			claiming: true,
			logsChannel: OTHER,
		};
		await interact("create ticket (every option)", click("CREATETICKET"));
		await interact("create ticket (DM)", {
			...click("CREATETICKET"),
			guild_id: undefined,
			member: undefined,
			user: { id: OWNER },
		});

		log.push({
			rows: Object.fromEntries(
				[...rows].map(([g, r]) => [g, Object.fromEntries(r)]),
			),
		});

		await expect(
			compactJson(
				JSON.parse(
					JSON.stringify(
						log,
						// permission bits in channel overwrites
						(_k, v: unknown) =>
							typeof v === "bigint" ? `${v}n` : v,
					),
				),
			).replace(/this code: `[0-9a-z]+`/g, "this code: `CODE`"),
		).toMatchFileSnapshot("__snapshots__/wire-features.txt");
	});
});
