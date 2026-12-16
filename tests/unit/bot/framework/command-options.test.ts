// command()'s install, localizations and attachment options: the slash payload has them
// only when set, and opting into user install or DMs can't skip a guild check.

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { arg } from "../../../../src/bot/framework/args";
import { command, slashGroup } from "../../../../src/bot/framework/command";
import { FeatureRegistry } from "../../../../src/bot/framework/feature";
import { markup, raw } from "../../../../src/bot/framework/markup";
import { reply } from "../../../../src/bot/framework/response";
import { slashPayloads } from "../../../../src/bot/framework/slash";
import { fwHarness } from "../../helpers/framework-harness";
import { base } from "../../helpers/interactions";

const docs = { usage: "x", description: "X", examples: [] };
const everywhere = {
	integrationTypes: ["guild", "user"] as ("guild" | "user")[],
	contexts: ["guild", "botDm", "privateChannel"] as (
		"guild" | "botDm" | "privateChannel"
	)[],
};

const roll = command({
	name: "roll",
	docs,
	args: {},
	install: everywhere,
	localizations: { fr: { name: "lancer", description: "Lance un dé" } },
	run: (ctx) => reply(markup`rolled in ${ctx.guild ? "a guild" : "a DM"}`),
});
const upload = command({
	name: "files import",
	docs,
	args: {
		file: arg.attachment({ description: "the file", fileTypes: [".json"] }),
	},
	text: false,
	localizations: { de: { description: "Importiert" } },
	run: (_ctx, { file }) => reply(raw(file.filename)),
});
const payloads = () =>
	slashPayloads(
		new FeatureRegistry([
			{
				name: "o",
				commands: [roll, upload],
				slashGroups: [slashGroup("files", "Files")],
			},
		]),
		(s) => s,
	);

describe("command options in the slash payload", () => {
	it("install and localizations, only when set", () => {
		expect(payloads().get("roll")).toEqual({
			type: 1,
			description: "X",
			default_member_permissions: null,
			options: [],
			name_localizations: { fr: "lancer" },
			description_localizations: { fr: "Lance un dé" },
			integration_types: [0, 1],
			contexts: [0, 1, 2],
		});
		expect(payloads().get("files")).toEqual({
			type: 1,
			description: "Files",
			default_member_permissions: null,
			options: [
				{
					type: d.ApplicationCommandOptionType.Subcommand,
					name: "import",
					description: "X",
					options: [
						{
							type: d.ApplicationCommandOptionType.Attachment,
							name: "file",
							description: "the file",
							required: true,
							file_types: [".json"],
						},
					],
					description_localizations: { de: "Importiert" },
				},
			],
		});
	});

	it("subcommands of one command must agree on install", () => {
		const other = command({
			name: "files export",
			docs,
			args: {},
			install: { integrationTypes: ["guild"], contexts: ["guild"] },
			run: () => reply("x"),
		});
		expect(() =>
			slashPayloads(
				new FeatureRegistry([
					{
						name: "o",
						commands: [upload, other],
						slashGroups: [slashGroup("files", "Files")],
					},
				]),
				(s) => s,
			),
		).toThrow(
			"/files export: every subcommand of /files needs the same install",
		);
	});
});

describe("opting into user install or DMs", () => {
	it("refuses guild requirements and guild arguments at definition", () => {
		for (const requires of [
			{ guild: true as const },
			{ fun: true as const },
			{ runner: ["manage_server" as const] },
			{ bot: ["manage_messages" as const] },
		])
			expect(() =>
				command({
					name: "x",
					docs,
					args: {},
					requires,
					install: {
						integrationTypes: ["user"],
						contexts: ["guild"],
					},
					run: () => reply("x"),
				}),
			).toThrow(
				"a command offered by user install or in DMs can't require",
			);
		expect(() =>
			command({
				name: "x",
				docs,
				args: { r: arg.role({ description: "r" }) },
				requires: { guild: true },
				install: {
					integrationTypes: ["guild"],
					contexts: ["guild", "botDm"],
				},
				run: () => reply("x"),
			}),
		).toThrow(
			"a command offered by user install or in DMs can't require guild",
		);
		// guild install in guilds only is today's default: anything goes
		expect(() =>
			command({
				name: "x",
				docs,
				args: {},
				requires: { guild: true, runner: ["manage_server"] },
				install: { integrationTypes: ["guild"], contexts: ["guild"] },
				run: () => reply("x"),
			}),
		).not.toThrow();
	});

	it("a role argument takes the rest of the text, so it must be last", () => {
		// a role's name can have spaces: in text it reads the rest of the message
		const withAfter = (r: "role" | "roles") =>
			command({
				name: "x",
				docs,
				args: {
					r: arg[r]({ description: "r" }),
					n: arg.words({ description: "n" }),
				},
				requires: { guild: true },
				run: () => reply("x"),
			});
		expect(() => withAfter("role")).toThrow(
			"x: r takes the rest, so it must be last",
		);
		expect(() => withAfter("roles")).toThrow(
			"x: r takes the rest, so it must be last",
		);
	});

	it("an attachment argument needs text: false", () => {
		expect(() =>
			command({
				name: "x",
				docs,
				args: { f: arg.attachment({ description: "f" }) },
				run: () => reply("x"),
			}),
		).toThrow("x: an attachment argument needs text: false");
	});

	it("a tagged argument needs slash: false", () => {
		const def = {
			name: "x",
			docs,
			args: {
				t: arg.tagged({
					description: "t",
					kinds: { w: arg.word({ description: "w" }) },
				}),
			},
			run: () => reply("x"),
		};
		expect(() => command(def)).toThrow(
			"x: a tagged argument needs slash: false",
		);
		expect(() => command({ ...def, slash: false })).not.toThrow();
	});

	it("a command offered in DMs runs there; others say they only work in a server", async () => {
		const { sent, handle } = await fwHarness([
			{
				name: "o",
				commands: [roll, upload],
				slashGroups: [slashGroup("files", "Files")],
			},
		]);
		const { guild_id: _g, member: _m, ...dm } = base;
		await handle({
			...dm,
			user: { id: "30" },
			channel: { id: "70", type: 1 },
			type: 2,
			data: { type: 1, name: "roll", options: [] },
		});
		await handle({
			...dm,
			user: { id: "30" },
			channel: { id: "70", type: 1 },
			type: 2,
			data: {
				type: 1,
				name: "files",
				options: [{ type: 1, name: "import", options: [] }],
			},
		});
		const contents = sent.map(
			(s) =>
				"respond" in s &&
				(s.respond as { data: { content: string } }).data.content,
		);
		expect(contents).toEqual([
			"rolled in a DM",
			"This only works in a server. Use it in a server channel where I am.",
		]);
	});

	it("a user-installed command in a server the bot isn't in runs without ctx.guild", async () => {
		const guildOnly = command({
			name: "where",
			docs,
			args: {},
			install: { integrationTypes: ["user"], contexts: ["guild"] },
			run: (ctx) =>
				reply(
					markup`in ${ctx.guild ? "guild " + ctx.guild.id : "no guild"}`,
				),
		});
		const { sent, handle } = await fwHarness([
			{ name: "o", commands: [roll, guildOnly] },
		]);
		const call = (name: string, owners: object) =>
			handle({
				...base,
				authorizing_integration_owners: owners,
				type: 2,
				data: { type: 1, name, options: [] },
			});
		// Discord leaves the guild install out where the bot isn't installed
		await call("roll", { 1: "30" });
		await call("roll", { 0: "10", 1: "30" });
		await call("where", { 1: "30" });
		const contents = sent.map(
			(s) =>
				"respond" in s &&
				(s.respond as { data: { content: string } }).data.content,
		);
		expect(contents).toEqual([
			"rolled in a DM",
			"rolled in a guild",
			"in no guild",
		]);
	});

	it("an attachment arrives resolved", async () => {
		const { sent, handle } = await fwHarness([
			{
				name: "o",
				commands: [upload],
				slashGroups: [slashGroup("files", "Files")],
			},
		]);
		await handle({
			...base,
			type: 2,
			data: {
				type: 1,
				name: "files",
				options: [
					{
						type: 1,
						name: "import",
						options: [{ type: 11, name: "file", value: "90" }],
					},
				],
				resolved: {
					attachments: {
						90: {
							id: "90",
							filename: "q.json",
							size: 1,
							url: "u",
							proxy_url: "p",
						},
					},
				},
			},
		});
		expect(sent).toEqual([
			{
				respond: expect.objectContaining({
					data: expect.objectContaining({ content: "q.json" }),
				}),
			},
		]);
	});
});

describe("text-only arguments", () => {
	const write = command({
		name: "write",
		docs,
		args: {
			code: arg.textOnly(arg.words({ description: "an old code" })),
		},
		run: (_ctx, { code }) => reply(raw(code === undefined ? "none" : code)),
	});

	it("aren't slash options; the slash command runs without them", async () => {
		const { fw, sent, handle, text } = await fwHarness([
			{ name: "t", commands: [write] },
		]);
		expect(fw.slashCommands((dg) => dg).get("write")?.options).toEqual([]);
		await handle({ ...base, type: 2, data: { type: 1, name: "write" } });
		await text("write", "abc def");
		await text("write");
		expect(
			sent.map((s) =>
				"respond" in s
					? (s.respond as { data: { content: string } }).data.content
					: (s as { body: { content: string } }).body.content,
			),
		).toEqual(["none", "<@30>, abc def", "<@30>, none"]);
	});
});
