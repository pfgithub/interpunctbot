// src/bot/framework/{command,feature,slash,usage,docs}.ts: what a definition registers.

import { describe, expect, it } from "vitest";
import { arg } from "../../../../src/bot/framework/args";
import {
	command,
	runCommand,
	slashGroup,
} from "../../../../src/bot/framework/command";
import { testCtx } from "../../helpers/test-ctx";
import {
	commandPage,
	docsPath,
} from "../../../../src/bot/framework/docs/command-docs";
import { element } from "../../../../src/bot/framework/elements";
import { FeatureRegistry } from "../../../../src/bot/framework/feature";
import { reply } from "../../../../src/bot/framework/response";
import { route } from "../../../../src/bot/framework/routes";
import { slashPayloads } from "../../../../src/bot/framework/slash";
import { usageName } from "../../../../src/bot/framework/usage";
import { en } from "../../../../src/bot/catalogs";
import { plainOf } from "../../../../src/bot/framework";
import { render } from "../../../../src/bot/framework/text-tree";

const docs = { usage: "x", description: "Does **x**.", examples: [] };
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
		runner: ["manage_server", "manage_messages_here"],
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
		expect(() =>
			command({ name: "x", docs: { notice: true }, args: {}, run }),
		).toThrow(/a notice has no slash form/);
		expect(() =>
			command({
				name: "x",
				docs,
				args: {},
				requires: { guild: true },
				text: { requires: {} },
				run,
			}),
		).toThrow(/text.requires must keep guild/);
	});

	it("the registry refuses duplicates and groups without a description", () => {
		expect(
			() => new FeatureRegistry([{ name: "f", commands: [addChannel] }]),
		).toThrow(/needs a slashGroup/);
		expect(
			() =>
				new FeatureRegistry([
					{ name: "f", commands: [addChannel], slashGroups: groups },
					{ name: "g", commands: [addChannel] },
				]),
		).toThrow(/two text commands named "autodelete add channel"/);
		const r = route({ prefix: "E", parse: () => ({}), handle: run });
		expect(() => new FeatureRegistry([{ name: "f", routes: [r] }])).toThrow(
			/taken/,
		);
	});

	it("indexes docs pages by path and refuses two at one path", () => {
		const page = { path: "/help/x", title: "X", summary: "X.", short: "x" };
		const error = {
			path: "/errors/x",
			error: { overview: "No.", detail: "", mainPath: "/help/x" },
		};
		const registry = new FeatureRegistry([
			{ name: "f", docsPages: [page, error] },
		]);
		expect([...registry.docsPages.keys()]).toEqual([
			"/help/x",
			"/errors/x",
		]);
		expect(
			() =>
				new FeatureRegistry([
					{ name: "f", docsPages: [page] },
					{ name: "g", docsPages: [{ ...page, title: "Y" }] },
				]),
		).toThrow(/two docs pages named "\/help\/x"/);
	});
});

describe("requires per surface", () => {
	it("text.requires replaces requires for the text command only", async () => {
		const cmd = command({
			name: "x",
			docs,
			args: {},
			requires: { runner: ["manage_server"] },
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
	const registry = new FeatureRegistry([
		{ name: "f", commands: [addChannel], slashGroups: groups },
	]);

	it("nest commands into groups, with plain descriptions", () => {
		const payloads = slashPayloads(registry, en, (dg) =>
			plainOf(dg).replace(/\*\*(.*?)\*\*/g, "$1"),
		);
		expect([...payloads.keys()]).toEqual(["autodelete"]);
		expect(payloads.get("autodelete")).toEqual({
			type: 1,
			description: "Autodelete",
			// Manage Server | Manage Messages, from requires.runner; servers only
			default_member_permissions: "8224",
			contexts: [0],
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
									channel_types: [0, 2, 4, 5, 13, 15, 16],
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
	it("are the metric names: text name, /slash path, element usage key or kind, route prefix", () => {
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
	it("the help page, permissions included", () => {
		expect(docsPath(addChannel)).toBe("/help/autodelete/add/channel");
		const perms = commandPage(addChannel, en)?.perms;
		expect(perms?.fun).toBeUndefined();
		expect(perms?.textOnly).toBeUndefined();
		expect(perms?.needs.map((n) => render(n))).toEqual([
			"You need Manage Server.",
			"You need Manage Messages in the channel.",
			"inter·punct needs Manage Messages.",
		]);
	});

	it("a slash-only command may have no help page of its own", () => {
		const noPage = { page: false as const, description: "List rules" };
		const list = command({
			name: "autodelete list",
			docs: noPage,
			args: {},
			text: false,
			run,
		});
		expect(docsPath(list)).toBeUndefined();
		expect(commandPage(list, en)).toBeUndefined();
		const payload = slashPayloads(
			new FeatureRegistry([
				{ name: "f", commands: [list], slashGroups: groups },
			]),
			en,
			(dg) => dg,
		).get("autodelete");
		expect(payload?.options[0]).toMatchObject({
			description: "List rules",
		});
		// a text command needs the page
		expect(() =>
			command({ name: "x", docs: noPage, args: {}, run }),
		).toThrow(/without a help page/);
	});
});
