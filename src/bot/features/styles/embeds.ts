// Style samples of legacy embeds: one with every field, and smaller ones to compare with
// plain text and components v2 layouts.

import { embed, markup, noAnswer, raw } from "../../framework";
import { discordCdn, markers } from "./images";
import { sampleLabel, postSample, type Topic } from "./topic";

export const embedsTopic: Topic = {
	summary:
		"an embed with every field, a description-only embed, an embed without a color, two embeds in one message",
	async post(ctx) {
		await postSample(ctx, {
			text: sampleLabel(
				"embeds",
				1,
				"every field: author with an icon, title with a link, description, color, fields, thumbnail, image, footer with an icon, timestamp",
			),
			embeds: [
				embed({
					author: {
						name: "inter·punct",
						url: "https://interpunct.info",
						iconUrl: discordCdn.avatar(0),
					},
					title: "The title, which links to interpunct.info",
					url: "https://interpunct.info",
					description: markup`The description has **bold**, *italic*, ${raw("`code`")}, a ${raw("[masked link](https://interpunct.info/help)")} and a mention: ${raw(`<@${ctx.user.id}>`)}.\n\nA second paragraph after an empty line.`,
					color: 0x5865f2,
					fields: [
						{ name: "Inline field", value: "First", inline: true },
						{ name: "Inline field", value: "Second", inline: true },
						{ name: "Inline field", value: "Third", inline: true },
						{
							name: "A field on its own line",
							value: "A field that isn't inline takes the whole width, so its text can be longer than the inline fields' text.",
						},
						{
							name: "Another inline field",
							value: raw("With **markdown** in it"),
							inline: true,
						},
					],
					thumbnail: discordCdn.avatar(1),
					image: discordCdn.avatar(2),
					footer: {
						text: "The footer, with an icon",
						iconUrl: discordCdn.emoji(markers.success),
					},
					timestamp: new Date(ctx.now()),
				}),
			],
		});
		await postSample(ctx, {
			text: sampleLabel("embeds", 2, "a description-only embed"),
			embeds: [
				embed({
					description:
						"Only a description: compare it with the same text as a message and in a layout.",
				}),
			],
		});
		await postSample(ctx, {
			text: sampleLabel("embeds", 3, "an embed without a color"),
			embeds: [
				embed({
					title: "No color",
					description:
						"Without a color, the bar on the left is gray.",
				}),
			],
		});
		await postSample(ctx, {
			text: sampleLabel("embeds", 4, "two embeds in one message"),
			embeds: [
				embed({ description: "The first embed.", color: 0xda373c }),
				embed({ description: "The second embed.", color: 0x23a55a }),
			],
		});
		return noAnswer;
	},
};
