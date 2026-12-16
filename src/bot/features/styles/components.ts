// Style samples of legacy message components: every button style and shape, a full row,
// and every select menu, enabled and disabled.
// Pressing one answers privately with what was pressed or chosen (route.ts sampleRoute).

import * as d from "discord-api-types/v10";
import {
	button,
	channelSelect,
	fixedText,
	mentionableSelect,
	noAnswer,
	roleSelect,
	select,
	userSelect,
	type Button,
	type Catalog,
	type GuildCtx,
	type View,
} from "../../framework";
import { rulesEmoji } from "../games/shared/buttons";
import { sampleLabel, postSample, someRole, type Topic } from "./topic";
import { choice, press } from "./route";

const styles = (b: Catalog["styles"]["buttons"]): Button<never>[] => [
	button({ label: b.primary, style: "primary", customId: press("Primary") }),
	button({ label: b.secondary, customId: press("Secondary") }),
	button({ label: b.success, style: "success", customId: press("Success") }),
	button({ label: b.danger, style: "danger", customId: press("Danger") }),
	button({ label: b.link, url: "https://interpunct.info" }),
];

const shapes = (b: Catalog["styles"]["buttons"]): Button<never>[] => [
	button({ emoji: "👍", customId: press("👍") }),
	button({ label: b.roll, emoji: "🎲", customId: press("Roll") }),
	button({ label: b.rules, emoji: rulesEmoji(), customId: press("Rules") }),
	button({
		label: b.disabled,
		style: "primary",
		disabled: true,
		customId: press("Disabled"),
	}),
	button({
		label: b.disabledLink,
		url: "https://interpunct.info",
		disabled: true,
	}),
];

function buttonsSample(ctx: GuildCtx): View {
	const t = ctx.guildT;
	const b = t.styles.buttons;
	return {
		text: sampleLabel(t, "buttons", 1, b.buttonsLabel),
		rows: [
			styles(b),
			shapes(b),
			[button({ label: b.longLabel, customId: press("the long label") })],
			[1, 2, 3, 4, 5].map((n) =>
				button({
					label: fixedText(String(n)),
					customId: press(String(n)),
				}),
			),
		],
	};
}

const fruitSelect = (b: Catalog["styles"]["buttons"]) =>
	select({
		placeholder: b.chooseFruit,
		customId: choice("string"),
		options: [
			{
				label: b.apple,
				value: "apple",
				description: b.appleDescription,
				emoji: "🍎",
			},
			{
				label: b.banana,
				value: "banana",
				description: b.bananaDescription,
				emoji: "🍌",
				default: true,
			},
			{ label: b.cherry, value: "cherry" },
		],
	});

function selectsSample(ctx: GuildCtx): View {
	const t = ctx.guildT;
	const b = t.styles.buttons;
	return {
		text: sampleLabel(t, "buttons", 2, b.selectsLabel),
		rows: [
			[fruitSelect(b)],
			[
				userSelect({
					placeholder: b.chooseMembers,
					max: 3,
					defaults: [ctx.user.id],
					customId: choice("user"),
				}),
			],
			[
				roleSelect({
					placeholder: b.chooseRoles,
					max: 3,
					defaults: [someRole(ctx)].filter((r) => r !== undefined),
					customId: choice("role"),
				}),
			],
			[
				channelSelect({
					placeholder: b.chooseChannel,
					defaults: [ctx.channelId],
					channelTypes: [d.ChannelType.GuildText],
					customId: choice("channel"),
				}),
			],
			[
				mentionableSelect({
					placeholder: b.chooseMentionables,
					max: 5,
					defaults: [{ user: ctx.user.id }],
					customId: choice("mentionable"),
				}),
			],
		],
	};
}

/** The colors of the select with no placeholder, by their values. */
const COLORS = ["red", "green", "blue", "yellow"] as const;

function limitsAndDisabledSample(ctx: GuildCtx): View {
	const t = ctx.guildT;
	const b = t.styles.buttons;
	return {
		text: sampleLabel(t, "buttons", 3, b.limitsLabel),
		rows: [
			[
				select({
					min: 0,
					max: 3,
					customId: choice("string"),
					options: COLORS.map((c) => ({
						label: b.colors[c],
						value: c,
					})),
				}),
			],
			[
				select({
					placeholder: b.disabledSelect,
					disabled: true,
					customId: choice("string"),
					options: [{ label: b.nothing, value: "nothing" }],
				}),
			],
			[
				userSelect({
					placeholder: b.disabledMemberSelect,
					disabled: true,
					customId: choice("user"),
				}),
			],
		],
	};
}

/** The samples, in the order they are posted. */
const SAMPLES: ((ctx: GuildCtx) => View)[] = [
	buttonsSample,
	selectsSample,
	limitsAndDisabledSample,
];

export const buttonsTopic: Topic = {
	summary: (t) => t.styles.buttons.summary,
	async post(ctx) {
		for (const sample of SAMPLES) await postSample(ctx, sample(ctx));
		return noAnswer;
	},
};
