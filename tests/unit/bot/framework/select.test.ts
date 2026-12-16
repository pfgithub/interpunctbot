// Select menus: their JSON, and their values reaching elements and routes (parts and
// ctx.input).

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { element } from "../../../../src/bot/framework/elements";
import type { Input } from "../../../../src/bot/framework/input";
import {
	button,
	channelSelect,
	mentionableSelect,
	message,
	roleSelect,
	select,
	userSelect,
	wireMessage,
	type Select,
} from "../../../../src/bot/framework/message";
import { reply } from "../../../../src/bot/framework/response";
import { route } from "../../../../src/bot/framework/routes";
import { command } from "../../../../src/bot/framework/command";
import { fwHarness } from "../../helpers/framework-harness";
import { press, slash } from "../../helpers/interactions";

describe("select menus", () => {
	it("become Discord's JSON, positioned like buttons", () => {
		const json = wireMessage(
			message("pick", [
				[button({ label: "b", customId: "B" })],
				[
					select({
						customId: "S",
						placeholder: "Pick one",
						min: 0,
						max: 2,
						options: [
							{
								label: "A",
								value: "a",
								description: "first",
								emoji: "🍎",
							},
							{ label: "B", value: "b", default: true },
						],
					}),
				],
				[userSelect({ customId: "U", defaults: ["1"] })],
				[roleSelect({ customId: "R", disabled: true })],
				[
					mentionableSelect({
						customId: "M",
						defaults: [{ user: "1" }, { role: "2" }],
					}),
				],
			]),
		);
		expect(json.components.map((r) => r.components)).toEqual([
			[expect.objectContaining({ custom_id: "#0#B" })],
			[
				{
					type: d.ComponentType.StringSelect,
					custom_id: "#1#S",
					placeholder: "Pick one",
					min_values: 0,
					max_values: 2,
					options: [
						{
							label: "A",
							value: "a",
							description: "first",
							emoji: { name: "🍎" },
						},
						{ label: "B", value: "b", default: true },
					],
				},
			],
			[
				{
					type: d.ComponentType.UserSelect,
					custom_id: "#2#U",
					default_values: [{ id: "1", type: "user" }],
				},
			],
			[
				{
					type: d.ComponentType.RoleSelect,
					custom_id: "#3#R",
					disabled: true,
				},
			],
			[
				{
					type: d.ComponentType.MentionableSelect,
					custom_id: "#4#M",
					default_values: [
						{ id: "1", type: "user" },
						{ id: "2", type: "role" },
					],
				},
			],
		]);
		expect(
			wireMessage(
				message("c", [
					[
						channelSelect({
							customId: "C",
							channelTypes: [d.ChannelType.GuildText],
						}),
					],
				]),
			).components[0]!.components[0],
		).toEqual({
			type: d.ComponentType.ChannelSelect,
			custom_id: "#0#C",
			channel_types: [0],
		});
	});

	it("refuse what Discord would refuse", () => {
		const options = (n: number) =>
			Array.from({ length: n }, (_, i) => ({
				label: "o",
				value: "" + i,
			}));
		expect(() =>
			wireMessage(
				message("x", [
					[select({ customId: "S", options: options(26) })],
				]),
			),
		).toThrow("more than 25 select options");
		expect(() =>
			wireMessage(
				message("x", [
					[
						select({
							customId: "S",
							options: [{ label: "x".repeat(101), value: "v" }],
						}),
					],
				]),
			),
		).toThrow("select option longer than 100");
		// a select shares its row with nothing (the type says so too)
		const mixed = [
			button({ label: "b", customId: "B" }),
			select({ customId: "S", options: options(1) }),
		] as unknown as [Select<never>];
		expect(() => wireMessage(message("x", [mixed]))).toThrow(
			"a row has up to 5 buttons, or one select menu",
		);
	});
});

type PickMsg = { t: "pick"; values: string[] };
const seen: { values?: string[]; input?: Input }[] = [];
const picker = element<{ picked: string[] }, PickMsg>({
	kind: "PICK",
	encode: () => ["p"],
	decode: ([tag, ...values]) =>
		tag === "p" ? { t: "pick", values } : undefined,
	render: (state) => ({
		text: undefined,
		rows: [
			[
				roleSelect<PickMsg>({
					max: 3,
					defaults: state.picked,
					on: { t: "pick", values: [] },
				}),
			],
		],
	}),
	update(state, msg, ctx) {
		seen.push({ values: msg.values, input: ctx.input });
		return { state: { picked: msg.values } };
	},
});
const pickRoute = route({
	prefix: "PR",
	parse: ([n, ...values]) => (n === "1" ? { values } : undefined),
	handle: (ctx, { values }) =>
		reply(`${values.join("+")} ${ctx.input?.chosen === undefined}`),
});
const feature = {
	name: "s",
	commands: [
		command({
			name: "pick",
			docs: { description: "P", examples: [] },
			args: {},
			run: (ctx) => picker.create(ctx, { picked: [] }),
		}),
	],
	elements: [picker],
	routes: [pickRoute],
};

describe("a select's values", () => {
	it("reach an element's decode and update, with ctx.input", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(slash("pick"));
		const first = sent[0] as {
			respond: { data: d.APIInteractionResponseCallbackData };
		};
		const row = first.respond.data
			.components![0] as d.APIActionRowComponent<d.APIRoleSelectComponent>;
		const id = row.components[0]!.custom_id;
		expect(id).toMatch(/^#0#E\|PICK\|\w+\|0\|p$/);
		await handle(
			press(id, {
				values: ["7", "8"],
				type: d.ComponentType.RoleSelect,
				resolved: { roles: { 7: { id: "7", name: "Seven" } } },
			}),
		);
		expect(seen.at(-1)!.values).toEqual(["7", "8"]);
		const input = seen.at(-1)!.input!;
		expect(input.selected).toEqual(["7", "8"]);
		expect(input.role("7")?.name).toBe("Seven");
		expect(input.role("8")).toBeUndefined();
		expect(input.role("__proto__")).toBeUndefined();
		// rendered again with the new defaults
		const update = sent.at(-1) as {
			respond: {
				type: number;
				data: d.APIInteractionResponseCallbackData;
			};
		};
		expect(update.respond.type).toBe(
			d.InteractionResponseType.UpdateMessage,
		);
		const again = update.respond.data
			.components![0] as d.APIActionRowComponent<d.APIRoleSelectComponent>;
		expect(again.components[0]!.default_values).toEqual([
			{ id: "7", type: "role" },
			{ id: "8", type: "role" },
		]);
	});

	it("are appended to a route's parts", async () => {
		const { sent, handle } = await fwHarness([feature]);
		await handle(press("#0#PR|1", { values: ["a", "b"] }));
		expect(sent).toEqual([
			{
				respond: expect.objectContaining({
					data: expect.objectContaining({ content: "a+b false" }),
				}),
			},
		]);
	});
});
