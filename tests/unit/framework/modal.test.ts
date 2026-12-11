// Modals with labelled inputs and text (modal.ts): their JSON, and what a submit gives
// handlers (parts and ctx.input).

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { command } from "../../../src/bot/framework/command";
import type { Input } from "../../../src/bot/framework/input";
import { md, modal } from "../../../src/bot/framework/message";
import {
	checkbox,
	checkboxGroup,
	fileUpload,
	labelled,
	modalText,
	radioGroup,
	selectInput,
	textInput,
	wireAnyModal,
} from "../../../src/bot/framework/modal";
import { openModal, reply } from "../../../src/bot/framework/response";
import { route } from "../../../src/bot/framework/routes";
import { base, fwHarness, slash } from "./fwharness";

const options = [
	{ label: "Red", value: "r", description: "warm" },
	{ label: "Blue", value: "b", default: true },
];

const form = modal({
	title: "Settings",
	customId: "FORM|7",
	items: [
		modalText(md`Hello ${"*you*"}`),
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
		expect(wireAnyModal(form)).toEqual({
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
			wireAnyModal(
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
			wireAnyModal(
				modal({ title: "x".repeat(46), customId: "M", items: [item] }),
			),
		).toThrow("modal title longer than 45");
		expect(() =>
			wireAnyModal(
				modal({
					title: "t",
					customId: "M",
					items: Array(6).fill(item),
				}),
			),
		).toThrow("a modal has 1 to 5 items");
		expect(() =>
			wireAnyModal(
				modal({ title: "t", customId: "M", items: [item, item] }),
			),
		).toThrow("modal key used twice: k");
		expect(() =>
			wireAnyModal(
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

	it("the old kind is unchanged", () => {
		expect(
			wireAnyModal(
				modal({ title: "T", customId: "M", fields: [{ label: "L" }] }),
			),
		).toEqual({
			custom_id: "M",
			title: "T",
			components: [
				{
					type: 1,
					components: [
						{ type: 4, custom_id: "f0", label: "L", style: 1 },
					],
				},
			],
		});
	});

	it("a field's key is its text input's custom_id", () => {
		const wired = wireAnyModal(
			modal({
				title: "T",
				customId: "M",
				fields: [{ label: "L", key: "value" }, { label: "K" }],
			}),
		);
		expect(
			wired.components.map(
				(r) =>
					(r as { components: { custom_id: string }[] })
						.components[0]!.custom_id,
			),
		).toEqual(["value", "f1"]);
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
			docs: { usage: "form", description: "F", examples: [] },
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
					data: wireAnyModal(form),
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
