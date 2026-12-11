// src/bot/framework/{command,feature,slash,usage,docs}.ts: what a definition registers.

import { describe, expect, it } from "vitest";
import { arg } from "../../../src/bot/framework/args";
import {
	command,
	runCommand,
	slashGroup,
} from "../../../src/bot/framework/command";
import { testCtx } from "../../../src/bot/framework/testing";
import { docsPath, helpData } from "../../../src/bot/framework/docs";
import { element } from "../../../src/bot/framework/elements";
import { Registry, textNameClashes } from "../../../src/bot/framework/feature";
import { reply } from "../../../src/bot/framework/response";
import { route } from "../../../src/bot/framework/routes";
import { slashPayloads } from "../../../src/bot/framework/slash";
import { usageName } from "../../../src/bot/framework/usage";

const docs = { usage: "x", description: "Does {Bold|x}.", examples: [] };
const run = () => reply("ok");

const addChannel = command({
	name: "autodelete add channel",
	docs,
	args: {
		channel: arg.channel({ description: "Channel" }),
		time: arg.duration({ description: "Time" }),
	},
	requires: {
		guild: true,
		runner: ["manage_bot", "manage_messages_here"],
		bot: { in: "channel", perms: ["manage_messages"] },
	},
	text: { aliases: ["ad add channel"] },
	run,
});
const groups = [
	slashGroup("autodelete", "Autodelete"),
	slashGroup("autodelete add", "Add a rule"),
];

describe("commands", () => {
	it("refuse definitions that can't work", () => {
		expect(() =>
			command({ name: "Bad Name", docs, args: {}, run }),
		).toThrow(/bad command name/);
		expect(() =>
			command({
				name: "x",
				docs,
				args: { c: arg.channel({ description: "" }) },
				run,
			}),
		).toThrow(/requires.guild/);
		expect(() =>
			command({
				name: "x",
				docs,
				args: {
					rest: arg.words({ description: "" }),
					w: arg.word({ description: "" }),
				},
				run,
			}),
		).toThrow(/must be last/);
		// only text reads arguments in order
		expect(() =>
			command({
				name: "x",
				docs,
				args: {
					rest: arg.words({ description: "" }),
					w: arg.word({ description: "" }),
				},
				text: false,
				run,
			}),
		).not.toThrow();
		expect(() =>
			command({
				name: "x",
				docs,
				args: {
					a: arg.optional(arg.word({ description: "" })),
					b: arg.word({ description: "" }),
				},
				run,
			}),
		).toThrow(/after an optional/);
		expect(() => command({ name: "a b c d", docs, args: {}, run })).toThrow(
			/three words/,
		);
	});

	it("the registry refuses duplicates and groups without a description", () => {
		expect(
			() => new Registry([{ name: "f", commands: [addChannel] }]),
		).toThrow(/needs a slashGroup/);
		expect(
			() =>
				new Registry([
					{ name: "f", commands: [addChannel], slashGroups: groups },
					{ name: "g", commands: [addChannel] },
				]),
		).toThrow(/two text commands named "autodelete add channel"/);
		const r = route({ prefix: "E", parse: () => ({}), handle: run });
		expect(() => new Registry([{ name: "f", routes: [r] }])).toThrow(
			/taken/,
		);
	});

	it("indexes docs pages by path and refuses two at one path", () => {
		const page = { path: "/help/x", title: "X", summary: "X.", body: "x" };
		const error = {
			path: "/errors/x",
			error: { overview: "No.", detail: "", mainPath: "/help/x" },
		};
		const registry = new Registry([
			{ name: "f", docsPages: [page, error] },
		]);
		expect([...registry.docsPages.keys()]).toEqual([
			"/help/x",
			"/errors/x",
		]);
		expect(
			() =>
				new Registry([
					{ name: "f", docsPages: [page] },
					{ name: "g", docsPages: [{ ...page, title: "Y" }] },
				]),
		).toThrow(/two docs pages named "\/help\/x"/);
	});
});

describe("text names next to the old router's", () => {
	it("refuse the same name or a word-prefix either way", () => {
		const old = ["autodelete", "ticket welcome", "tictactoe"];
		expect(
			textNameClashes(
				[
					"autodelete add channel",
					"ticket",
					"tic",
					"tictactoe",
					"rank",
				],
				old,
			),
		).toEqual([
			"ip!autodelete add channel (framework) and ip!autodelete (old router)",
			"ip!ticket (framework) and ip!ticket welcome (old router)",
			"ip!tictactoe (framework) and ip!tictactoe (old router)",
		]);
	});
});

describe("requires per surface", () => {
	it("text.requires replaces requires for the text command only", async () => {
		const cmd = command({
			name: "x",
			docs,
			args: {},
			requires: { runner: ["manage_bot"] },
			text: { requires: {} },
			run,
		});
		const kind = async (surface: "text" | "slash") =>
			(
				await runCommand(cmd, testCtx({ surface }), [], () => ({
					args: {},
				}))
			).kind;
		expect(await kind("text")).toBe("response");
		expect(await kind("slash")).toBe("denied");
	});
});

describe("slash registrations", () => {
	const registry = new Registry([
		{ name: "f", commands: [addChannel], slashGroups: groups },
	]);

	it("nest commands into groups, with plain descriptions", () => {
		const payloads = slashPayloads(registry, (dg) =>
			dg.replace(/\{Bold\|(.*?)\}/g, "$1"),
		);
		expect([...payloads.keys()]).toEqual(["autodelete"]);
		expect(payloads.get("autodelete")).toEqual({
			type: 1,
			description: "Autodelete",
			default_member_permissions: null,
			options: [
				{
					type: 2,
					name: "add",
					description: "Add a rule",
					options: [
						{
							type: 1,
							name: "channel",
							description: "Does x.",
							options: [
								{
									type: 7,
									name: "channel",
									description: "Channel",
									required: true,
									channel_types: undefined,
								},
								{
									type: 3,
									name: "time",
									description: "Time",
									required: true,
									autocomplete: true,
								},
							],
						},
					],
				},
			],
		});
	});
});

describe("usage counter names", () => {
	it("are the old code's", () => {
		expect(usageName.text(addChannel)).toBe("autodelete add channel");
		expect(usageName.slash(addChannel.slashPath!)).toBe(
			"/autodelete add channel",
		);
		const game = element({
			kind: "TTT",
			usageKey: "GAME",
			encode: () => [],
			decode: () => undefined,
			render: () => ({}),
			update: () => ({}),
		});
		expect(usageName.element(game)).toBe("GAME");
		expect(usageName.element({ ...game, usageKey: undefined })).toBe("TTT");
		expect(
			usageName.route(
				route({ prefix: "GRANTROLE", parse: () => ({}), handle: run }),
			),
		).toBe("GRANTROLE");
		expect(usageName.modal).toBe("modal");
	});
});

describe("docs", () => {
	it("the old router's help data, permissions included", () => {
		expect(docsPath(addChannel)).toBe("/help/autodelete/add/channel");
		expect(helpData(addChannel).perms).toEqual({
			fun: undefined,
			raw_message: undefined,
			runner: ["manage_bot", "manage_messages_thischannel"],
			bot: ["manage_messages"],
		});
	});

	it("a slash-only command may have no help page of its own", () => {
		const noPage = { page: false as const, description: "List rules" };
		const list = command({
			name: "autodelete list",
			docs: noPage,
			args: {},
			text: false,
			errorStyle: "fancy",
			run,
		});
		expect(docsPath(list)).toBeUndefined();
		expect(() => helpData(list)).toThrow(/no help page/);
		const payload = slashPayloads(
			new Registry([
				{ name: "f", commands: [list], slashGroups: groups },
			]),
			(dg) => dg,
		).get("autodelete");
		expect(payload?.options[0]).toMatchObject({
			description: "List rules",
		});
		// a text command or router-style errors need the page
		expect(() =>
			command({
				name: "x",
				docs: noPage,
				args: {},
				errorStyle: "fancy",
				run,
			}),
		).toThrow(/without a help page/);
		expect(() =>
			command({ name: "x", docs: noPage, args: {}, text: false, run }),
		).toThrow(/without a help page/);
	});
});
