// Style samples of legacy message components: every button style and shape, a full row,
// and every select menu, enabled and disabled (plans/ux-style.md M9–M12, I1–I3, I7, DF5).
// Pressing one answers privately with what was pressed or chosen (common.ts sampleRoute).

import * as d from "discord-api-types/v10";
import {
	button,
	channelSelect,
	mentionableSelect,
	none,
	roleSelect,
	select,
	userSelect,
	type Button,
	type GuildCtx,
} from "../../../framework";
import { RULES_EMOJI } from "../../games/shared/button-games";
import { label, send, type Topic } from "./common";
import { sampleRoute } from "./route";

const press = (name: string) => sampleRoute.id("b", name);
const chosen = (kind: string) => sampleRoute.id("s", kind);

/** Discord's longest button label: 80 characters. */
const LONG_LABEL =
	"A long label that goes on and on, to show where Discord cuts a button's text off";

const styles: Button<never>[] = [
	button({ label: "Primary", style: "primary", customId: press("Primary") }),
	button({ label: "Secondary", customId: press("Secondary") }),
	button({ label: "Success", style: "success", customId: press("Success") }),
	button({ label: "Danger", style: "danger", customId: press("Danger") }),
	button({ label: "Link", url: "https://interpunct.info" }),
];

const shapes: Button<never>[] = [
	button({ emoji: "👍", customId: press("👍") }),
	button({ label: "Roll", emoji: "🎲", customId: press("Roll") }),
	button({ label: "Rules", emoji: RULES_EMOJI, customId: press("Rules") }),
	button({
		label: "Disabled",
		style: "primary",
		disabled: true,
		customId: press("Disabled"),
	}),
	button({
		label: "Disabled link",
		url: "https://interpunct.info",
		disabled: true,
	}),
];

/** The bot's highest role other than @everyone, as a default value: any role works. */
function aRole(ctx: GuildCtx): string[] {
	const guild = ctx.guild.id; // the command requires a server
	const role = ctx.guilds
		.roles(guild)
		.filter((r) => r.id !== guild)
		.sort((a, b) => b.position - a.position)[0];
	return role ? [role.id] : [];
}

export const buttonsTopic: Topic = {
	summary:
		"every button style, emoji buttons, disabled buttons, a long label, a full row of 5, every select menu with defaults, limits and disabled",
	async post(ctx) {
		await send(ctx, {
			text: label(
				"buttons",
				1,
				"buttons: the five styles; emoji-only, emoji with a label, disabled; a long label; a full row of 5",
			),
			rows: [
				styles,
				shapes,
				[
					button({
						label: LONG_LABEL,
						customId: press("the long label"),
					}),
				],
				[1, 2, 3, 4, 5].map((n) =>
					button({ label: String(n), customId: press(String(n)) }),
				),
			],
		});
		await send(ctx, {
			text: label(
				"buttons",
				2,
				"select menus: string (with descriptions, emoji and a default), member, role, channel, mentionable; the last four show their defaults",
			),
			rows: [
				[
					select({
						placeholder: "Choose a fruit",
						customId: chosen("string"),
						options: [
							{
								label: "Apple",
								value: "apple",
								description: "Red or green",
								emoji: "🍎",
							},
							{
								label: "Banana",
								value: "banana",
								description: "Chosen when the menu is shown",
								emoji: "🍌",
								default: true,
							},
							{ label: "Cherry", value: "cherry" },
						],
					}),
				],
				[
					userSelect({
						placeholder: "Choose members",
						max: 3,
						defaults: [ctx.user.id],
						customId: chosen("user"),
					}),
				],
				[
					roleSelect({
						placeholder: "Choose roles",
						max: 3,
						defaults: aRole(ctx),
						customId: chosen("role"),
					}),
				],
				[
					channelSelect({
						placeholder: "Choose a text channel",
						defaults: [ctx.channelId],
						channelTypes: [d.ChannelType.GuildText],
						customId: chosen("channel"),
					}),
				],
				[
					mentionableSelect({
						placeholder: "Choose members or roles",
						max: 5,
						defaults: [{ user: ctx.user.id }],
						customId: chosen("mentionable"),
					}),
				],
			],
		});
		await send(ctx, {
			text: label(
				"buttons",
				3,
				"select menus: choose 0 to 3, with no placeholder text; and two disabled ones",
			),
			rows: [
				[
					select({
						min: 0,
						max: 3,
						customId: chosen("string"),
						options: ["Red", "Green", "Blue", "Yellow"].map(
							(c) => ({ label: c, value: c.toLowerCase() }),
						),
					}),
				],
				[
					select({
						placeholder: "A disabled select menu",
						disabled: true,
						customId: chosen("string"),
						options: [{ label: "Nothing", value: "nothing" }],
					}),
				],
				[
					userSelect({
						placeholder: "A disabled member select menu",
						disabled: true,
						customId: chosen("user"),
					}),
				],
			],
		});
		return none;
	},
};
