// A feature that exists only for the framework's scenario tests of Discord's newer
// message features (tests/scenarios/framework-discord.test.ts): embeds, select menus,
// components v2 layouts (and a legacy message becoming one), modals with labelled
// inputs. Registered only when INTERPUNCT_TEST_FEATURE=1, as the other test feature.

import {
	button,
	command,
	container,
	defer,
	element,
	embed,
	labelled,
	layout,
	md,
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
	type Feature,
	type View,
} from "../../framework";

const docs = (usage: string, description: string) => ({
	usage,
	description,
	examples: [],
});

type FlipState = {
	layout: boolean;
	roles: string[];
	note: string;
	agreed: boolean;
};
type FlipMsg =
	| { t: "up" }
	| { t: "down" }
	| { t: "slow" }
	| { t: "roles"; values: string[] }
	| { t: "form" }
	| { t: "note"; note: string };

const TAGS = {
	up: "u",
	down: "d",
	slow: "s",
	roles: "r",
	form: "f",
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
		const summary = md`roles ${state.roles.join(" ") || "none"}, note ${state.note || "none"}${state.agreed ? ", agreed" : ""}`;
		if (!state.layout)
			return {
				text: md`Legacy card: ${summary}`,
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
				textBlock(md`Layout card: ${summary}`),
				section(
					"Go back to a legacy message",
					button({ label: "Back", on: { t: "down" } }),
				),
			]),
			row(button({ label: "Form", on: { t: "form" } })),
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
				await new Promise((r) => setTimeout(r, 2600));
				return { state: { ...state, layout: true } };
			case "roles":
				return { state: { ...state, roles: msg.values } };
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
					},
				};
		}
	},
});

const flipCommand = command({
	name: "fwnew flip",
	docs: docs("fwnew flip", "Starts a card."),
	args: {},
	run: (ctx) =>
		flip.create(ctx, { layout: false, roles: [], note: "", agreed: false }),
});

const card = () =>
	layout([
		textBlock(md`A card for ${mention({ user: "1", ping: false })}`),
		section(
			raw("**bold**"),
			button({ label: "Site", url: "https://interpunct.info" }),
		),
	]);

const cardCommand = command({
	name: "fwnew card",
	docs: docs("fwnew card", "Answers with a layout."),
	args: {},
	run: () => reply(card(), { tone: "success" }),
});

const slowCard = command({
	name: "fwnew slowcard",
	docs: docs("fwnew slowcard", "Answers with a layout after thinking."),
	args: {},
	run: () =>
		defer("public", async () => {
			await new Promise((r) => setTimeout(r, 50));
			return reply(card());
		}),
});

/** A legacy message sent and then edited into a layout, outside an interaction. */
const relay = command({
	name: "fwnew relay",
	docs: docs(
		"fwnew relay",
		"Posts a legacy message and edits it into a layout.",
	),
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
	docs: docs(
		"fwnew unrelay",
		"Tries to edit a layout into a legacy message.",
	),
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
