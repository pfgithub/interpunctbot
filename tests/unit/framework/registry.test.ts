// src/bot/framework/{command,feature,slash,usage,docs}.ts: what a definition registers.

import { describe, expect, it } from "vitest";
import { arg } from "../../../src/bot/framework/args";
import { command, slashGroup } from "../../../src/bot/framework/command";
import { docsPath, helpData } from "../../../src/bot/framework/docs";
import { element } from "../../../src/bot/framework/elements";
import { Registry } from "../../../src/bot/framework/feature";
import { reply } from "../../../src/bot/framework/response";
import { route } from "../../../src/bot/framework/routes";
import {
	mergeSlashCommand,
	slashPayloads,
} from "../../../src/bot/framework/slash";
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
		runner: ["manage_bot", "manage_messages"],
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

	it("merge into an old group of the same name", () => {
		const ours = slashPayloads(registry, (dg) => dg).get("autodelete")!;
		const old = {
			description: "Old description",
			options: [
				{ type: 1, name: "list", description: "List" },
				{
					type: 2,
					name: "add",
					description: "Add",
					options: [
						{ type: 1, name: "prefix", description: "Prefix" },
					],
				},
			],
		} as {
			description: string;
			options: Parameters<typeof mergeSlashCommand>[1]["options"];
		};
		const merged = mergeSlashCommand("autodelete", old, ours);
		expect(merged.description).toBe("Old description");
		expect(
			merged.options!.map((o) => [
				o.name,
				"options" in o ? o.options?.map((x) => x.name) : undefined,
			]),
		).toEqual([
			["list", undefined],
			["add", ["prefix", "channel"]],
		]);
		expect(() => mergeSlashCommand("autodelete", merged, ours)).toThrow(
			/defined twice/,
		);
		expect(() => mergeSlashCommand("x", { options: [] }, ours)).toThrow(
			/defined twice/,
		);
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
});
