// Modals with labelled inputs and text (modal.ts): their JSON, and what a submit gives
// handlers (parts and ctx.input).

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { command } from "../../../../src/bot/framework/command";
import type { Input } from "../../../../src/bot/framework/input";
import { modal } from "../../../../src/bot/framework/message";
import { markup } from "../../../../src/bot/framework/markup";
import {
	checkbox,
	checkboxGroup,
	fileUpload,
	labelled,
	modalText,
	radioGroup,
	selectInput,
	textInput,
	wireModal,
} from "../../../../src/bot/framework/modal";
import { fail, openModal, reply } from "../../../../src/bot/framework/response";
import { route } from "../../../../src/bot/framework/routes";
import { fwHarness } from "../../helpers/framework-harness";
import { base, press, slash, submit } from "../../helpers/interactions";

const options = [
	{ label: "Red", value: "r", description: "warm" },
	{ label: "Blue", value: "b", default: true },
];

const form = modal({
	title: "Settings",
	customId: "FORM|7",
	items: [
		modalText(markup`Hello ${"*you*"}`),
		labelled({
			label: "Name",
			description: "what to call it",
			key: "name",
			input: textInput({
				placeholder: "a name",
				maxLength: 20,
				value: "x",
			}),
		}),
		labelled({
			label: "Roles",
			key: "roles",
			input: selectInput({ type: "roleSelect", max: 3, required: false }),
		}),
		labelled({
			label: "Colour",
			key: "colour",
			input: radioGroup({ options, required: true }),
		}),
		labelled({
			label: "Agree",
			key: "agree",
			input: checkbox({ default: true }),
		}),
	],
});

describe("modals with items", () => {
	it("become labels and text displays", () => {
		expect(wireModal(form)).toEqual({
			custom_id: "FORM|7",
			title: "Settings",
			components: [
				{ type: 10, content: "Hello \\*you\\*" },
				{
					type: 18,
					label: "Name",
					description: "what to call it",
					component: {
						type: 4,
						custom_id: "name",
						style: 1,
						value: "x",
						placeholder: "a name",
						max_length: 20,
					},
				},
				{
					type: 18,
					label: "Roles",
					component: {
						type: 6,
						custom_id: "roles",
						max_values: 3,
						required: false,
					},
				},
				{
					type: 18,
					label: "Colour",
					component: {
						type: 21,
						custom_id: "colour",
						options: [
							{ value: "r", label: "Red", description: "warm" },
							{ value: "b", label: "Blue", default: true },
						],
						required: true,
					},
				},
				{
					type: 18,
					label: "Agree",
					component: { type: 23, custom_id: "agree", default: true },
				},
			],
		});
		expect(
			wireModal(
				modal({
					title: "Files",
					customId: "F",
					items: [
						labelled({
							label: "Upload",
							key: "up",
							input: fileUpload({
								max: 3,
								fileTypes: ["image", ".txt"],
							}),
						}),
						labelled({
							label: "Pick",
							key: "pick",
							input: checkboxGroup({ options, min: 0 }),
						}),
						labelled({
							label: "Kind",
							key: "kind",
							input: selectInput({ type: "select", options }),
						}),
					],
				}),
			).components.map((c) => (c as d.APILabelComponent).component),
		).toEqual([
			{
				type: 19,
				custom_id: "up",
				max_values: 3,
				file_types: ["image", ".txt"],
			},
			{
				type: 22,
				custom_id: "pick",
				options: [
					{ value: "r", label: "Red", description: "warm" },
					{ value: "b", label: "Blue", default: true },
				],
				min_values: 0,
			},
			{
				type: 3,
				custom_id: "kind",
				options: [
					{ label: "Red", value: "r", description: "warm" },
					{ label: "Blue", value: "b", default: true },
				],
			},
		]);
	});

	it("refuse what Discord would refuse", () => {
		const item = labelled({ label: "L", key: "k", input: textInput() });
		expect(() =>
			wireModal(
				modal({ title: "x".repeat(46), customId: "M", items: [item] }),
			),
		).toThrow("modal title longer than 45");
		expect(() =>
			wireModal(
				modal({
					title: "t",
					customId: "M",
					items: Array(6).fill(item),
				}),
			),
		).toThrow("a modal has 1 to 5 items");
		expect(() =>
			wireModal(
				modal({ title: "t", customId: "M", items: [item, item] }),
			),
		).toThrow("modal key used twice: k");
		expect(() =>
			wireModal(
				modal({
					title: "t",
					customId: "M",
					items: [
						labelled({
							label: "r",
							key: "r",
							input: radioGroup({ options: options.slice(0, 1) }),
						}),
					],
				}),
			),
		).toThrow("a radio group has 2 to 10 options");
	});
});

const seen: { parts: string[]; input?: Input }[] = [];
const formRoute = route({
	prefix: "FORM",
	parse: (parts) => ({ parts }),
	handle: (ctx, { parts }) => {
		seen.push({ parts, input: ctx.input });
		return reply("ok", { visibility: "private" });
	},
});
const feature = {
	name: "m",
	commands: [
		command({
			name: "form",
			docs: { description: "F", examples: [] },
			args: {},
			run: () => openModal(form),
		}),
	],
	routes: [formRoute],
};

describe("a submit", () => {
	it("opens as a modal response", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("form"));
		expect(sent).toEqual([
			{
				respond: {
					type: d.InteractionResponseType.Modal,
					// kept, for Keep editing: its custom_id names the kept row
					data: {
						...wireModal(form),
						custom_id: expect.stringMatching(/^FORM\|7\|~~f\w+$/),
					},
				},
			},
		]);
	});

	it("gives text inputs as parts, and every field typed on ctx.input", async () => {
		const { handle } = await fwHarness([feature]);
		await handle({
			...base,
			type: d.InteractionType.ModalSubmit,
			data: {
				custom_id: "FORM|7",
				components: [
					{ type: 10, id: 1 },
					{
						type: 18,
						id: 2,
						component: {
							type: 4,
							id: 3,
							custom_id: "name",
							value: "Bob",
						},
					},
					{
						type: 18,
						id: 4,
						component: {
							type: 6,
							id: 5,
							custom_id: "roles",
							values: ["40"],
						},
					},
					{
						type: 18,
						id: 6,
						component: {
							type: 21,
							id: 7,
							custom_id: "colour",
							value: null,
						},
					},
					{
						type: 18,
						id: 8,
						component: {
							type: 23,
							id: 9,
							custom_id: "agree",
							value: false,
						},
					},
					{
						type: 18,
						id: 10,
						component: {
							type: 19,
							id: 11,
							custom_id: "up",
							values: ["90"],
						},
					},
					{
						type: 18,
						id: 12,
						component: {
							type: 22,
							id: 13,
							custom_id: "pick",
							values: ["r", "b"],
						},
					},
				],
				resolved: {
					roles: { 40: { id: "40", name: "Helpers" } },
					attachments: {
						90: {
							id: "90",
							filename: "a.png",
							size: 1,
							url: "u",
							proxy_url: "p",
						},
					},
				},
			},
		});
		const { parts, input } = seen.at(-1)!;
		expect(parts).toEqual(["7", "Bob"]);
		expect(input!.text("name")).toBe("Bob");
		expect(input!.chosen("roles")).toEqual(["40"]);
		expect(input!.role("40")?.name).toBe("Helpers");
		expect(input!.choice("colour")).toBeNull();
		expect(input!.checked("agree")).toBe(false);
		expect(input!.files("up").map((a) => a.filename)).toEqual(["a.png"]);
		expect(input!.ticked("pick")).toEqual(["r", "b"]);
		expect(() => input!.text("agree")).toThrow(
			"modal field agree: checkbox, not text",
		);
		expect(() => input!.text("nope")).toThrow(
			"modal field nope: missing, not text",
		);
	});
});

describe("a kept form", () => {
	// a form that does something once: it refuses what's too long
	const sendRoute = route({
		prefix: "SEND",
		parse: () => ({}),
		handle: (ctx) =>
			ctx.input!.text("f0").length > 3
				? fail(ctx.t.framework.tooLong(3, ctx.input!.text("f0").length))
				: reply("sent", { visibility: "private" }),
	});
	const sendForm = modal({
		title: "Send",
		customId: "SEND",
		items: [labelled({ label: "Text", key: "f0", input: textInput({}) })],
	});
	const sending = {
		name: "s",
		commands: [
			command({
				name: "send",
				docs: { description: "S", examples: [] },
				args: {},
				run: () => openModal(sendForm),
			}),
		],
		routes: [sendRoute],
	};
	const last = (sent: unknown[]) =>
		(sent.at(-1) as { respond: d.APIInteractionResponse }).respond;
	const opened = async (h: Awaited<ReturnType<typeof fwHarness>>) => {
		await h.handle(slash("send"));
		const r = last(h.sent);
		if (r.type !== d.InteractionResponseType.Modal)
			throw new Error("no form");
		return r.data.custom_id;
	};
	const keepEditing = (r: d.APIInteractionResponse) => {
		const data = (r as d.APIInteractionResponseChannelMessageWithSource)
			.data;
		const row = data.components!.at(
			-1,
		) as d.APIActionRowComponent<d.APIButtonComponentWithCustomId>;
		return row.components[0]!;
	};

	it("a refused submit gets Keep editing, which opens the form with what was typed", async () => {
		const h = await fwHarness([sending]);
		const id = await opened(h);
		expect(id).toMatch(/^SEND\|~~f\w+$/);
		await h.handle(submit(id, ["too long"]));
		const button = keepEditing(last(h.sent));
		expect(button.label).toBe("Keep editing");
		await h.handle(press(button.custom_id));
		const again = last(h.sent);
		if (again.type !== d.InteractionResponseType.Modal)
			throw new Error("no form");
		expect(again.data.custom_id).toBe(id);
		expect(again.data.components[0]).toMatchObject({
			component: { custom_id: "f0", value: "too long" },
		});
		// someone else's press of it: the form isn't theirs
		await h.handle(press(button.custom_id, { from: { user: "31" } }));
		expect(JSON.stringify(last(h.sent))).toContain(
			"This form is out of date",
		);
		// the submit that goes through is the form done with
		await h.handle(submit(id, ["ok"]));
		expect(JSON.stringify(last(h.sent))).toContain("sent");
		await h.handle(press(button.custom_id));
		expect(JSON.stringify(last(h.sent))).toContain(
			"This form is out of date",
		);
	});
});
