// A feature that exists only for the framework's scenario tests of Discord's newer
// message features (tests/scenarios/framework-discord.test.ts): embeds, select menus,
// components v2 layouts (and a legacy message becoming one) with a collapsible and an
// overflow menu, modals with labelled inputs. Given to the bot with the other test feature
// (../index.ts).

import {
	button,
	command,
	container,
	defer,
	element,
	embed,
	labelled,
	layout,
	markup,
	mention,
	modal,
	raw,
	reply,
	row,
	roleSelect,
	section,
	slashGroup,
	textBlock,
	textInput,
	checkbox,
	collapsible,
	colorPicker,
	overflowMenu,
	type Feature,
	type View,
} from "../../../../src/bot/framework";
import { sleep } from "../../../../src/lib/sleep";

const docs = (description: string) => ({
	description,
	examples: [],
});

type FlipState = {
	layout: boolean;
	roles: string[];
	note: string;
	agreed: boolean;
	/** the form's color, 0xRRGGBB */
	color?: number | null;
};
type FlipMsg =
	| { t: "up" }
	| { t: "down" }
	| { t: "slow" }
	| { t: "roles"; values: string[] }
	| { t: "form" }
	| { t: "menu" }
	| { t: "note"; note: string };

const TAGS = {
	up: "u",
	down: "d",
	slow: "s",
	roles: "r",
	form: "f",
	menu: "m",
	note: "n",
};

/** A card that starts as a legacy message and can become a layout (and try to go back). */
const flip = element<FlipState, FlipMsg>({
	kind: "FWFLIP",
	encode: (msg) => [TAGS[msg.t]],
	decode([tag, ...rest]) {
		if (tag === "u") return { t: "up" };
		if (tag === "d") return { t: "down" };
		if (tag === "s") return { t: "slow" };
		if (tag === "r") return { t: "roles", values: rest };
		if (tag === "f") return { t: "form" };
		if (tag === "m") return { t: "menu" };
		if (tag === "n" && rest.length === 1)
			return { t: "note", note: rest[0]! }; // rest has one element
		return undefined;
	},
	render(state): View<FlipMsg> {
		const roles = roleSelect<FlipMsg>({
			placeholder: "Roles",
			max: 3,
			min: 0,
			defaults: state.roles,
			on: { t: "roles", values: [] },
		});
		const color =
			state.color == null
				? ""
				: `, color #${state.color.toString(16).padStart(6, "0")}`;
		const summary = markup`roles ${state.roles.join(" ") || "none"}, note ${state.note || "none"}${state.agreed ? ", agreed" : ""}${color}`;
		if (!state.layout)
			return {
				text: markup`Legacy card: ${summary}`,
				embeds: [embed({ title: "Card", description: summary })],
				rows: [
					[
						button({ label: "Upgrade", on: { t: "up" } }),
						button({ label: "Slow upgrade", on: { t: "slow" } }),
						button({ label: "Form", on: { t: "form" } }),
					],
					[roles],
				],
			};
		return layout([
			container({ accent: 0x5865f2 }, [
				textBlock(markup`Layout card: ${summary}`),
				section(
					"Go back to a legacy message",
					button({ label: "Back", on: { t: "down" } }),
				),
			]),
			collapsible({
				label: "More",
				blocks: [
					row(
						button({ label: "Form", on: { t: "form" } }),
						overflowMenu({
							items: [
								{
									label: "Note from the menu",
									on: { t: "menu" },
								},
								{
									label: "Docs",
									url: "https://interpunct.info",
								},
							],
						}),
					),
				],
			}),
			row(roles),
		]);
	},
	async update(state, msg, ctx) {
		switch (msg.t) {
			case "up":
				return { state: { ...state, layout: true } };
			case "down":
				return { state: { ...state, layout: false } };
			case "slow":
				// slower than the interaction's auto-defer: the update fills a deferred one
				await sleep(2600);
				return { state: { ...state, layout: true } };
			case "roles":
				return { state: { ...state, roles: msg.values } };
			case "menu":
				return { state: { ...state, note: "menu" } };
			case "form":
				return {
					modal: modal({
						title: "Card",
						items: [
							labelled({
								label: "Note",
								key: "note",
								input: textInput({ value: state.note }),
							}),
							labelled({
								label: "Agree",
								key: "agree",
								input: checkbox(),
							}),
							labelled({
								label: "Color",
								key: "color",
								input: colorPicker({ required: false }),
							}),
						],
						on: { t: "note", note: "" },
					}),
				};
			case "note":
				return {
					state: {
						...state,
						note: msg.note,
						agreed: ctx.input?.checked("agree") ?? false,
						color: ctx.input?.color("color") ?? null,
					},
				};
		}
	},
});

const flipCommand = command({
	name: "fwnew flip",
	docs: docs("Starts a card."),
	args: {},
	run: (ctx) =>
		flip.create(ctx, { layout: false, roles: [], note: "", agreed: false }),
});

const card = () =>
	layout([
		textBlock(markup`A card for ${mention({ user: "1", ping: false })}`),
		section(
			raw("**bold**"),
			button({ label: "Site", url: "https://interpunct.info" }),
		),
	]);

const cardCommand = command({
	name: "fwnew card",
	docs: docs("Answers with a layout."),
	args: {},
	run: () => reply(card(), { tone: "success" }),
});

const slowCard = command({
	name: "fwnew slowcard",
	docs: docs("Answers with a layout after thinking."),
	args: {},
	run: () =>
		defer("public", async () => {
			await sleep(50);
			return reply(card());
		}),
});

/** A legacy message sent and then edited into a layout, outside an interaction. */
const relay = command({
	name: "fwnew relay",
	docs: docs("Posts a legacy message and edits it into a layout."),
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const sent = await ctx.discord.send(ctx.channelId, {
			text: raw("legacy"),
			embeds: [embed({ description: "an embed" })],
		});
		await ctx.discord.edit(ctx.channelId, sent.id, card());
		return reply("Relayed.");
	},
});

/** A layout edited with a legacy message: Discord refuses it. */
const unrelay = command({
	name: "fwnew unrelay",
	docs: docs("Tries to edit a layout into a legacy message."),
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const sent = await ctx.discord.send(ctx.channelId, card());
		await ctx.discord.edit(ctx.channelId, sent.id, { text: raw("legacy") });
		return reply("Unrelayed.");
	},
});

export const discordFeaturesTest: Feature = {
	name: "fwnew",
	commands: [flipCommand, cardCommand, slowCard, relay, unrelay],
	slashGroups: [
		slashGroup("fwnew", "Framework tests of newer Discord features"),
	],
	elements: [flip],
};
