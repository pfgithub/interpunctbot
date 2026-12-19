// Style samples of legacy embeds: one with every field, and smaller ones to compare with
// plain text and components v2 layouts.

import { embed, mention } from "../../framework";
import { discordCdn, markers } from "./images";
import { messageSample, type Topic } from "./topic";

export const embedsTopic: Topic = {
	summary: (t) => t.styles.embeds.summary,
	samples: (t) => {
		const e = t.styles.embeds;
		return [
			messageSample(e.everyFieldLabel, (ctx, label) => ({
				text: label,
				embeds: [
					embed({
						author: {
							name: e.author,
							url: "https://interpunct.info",
							iconUrl: discordCdn.avatar(0),
						},
						title: e.title,
						url: "https://interpunct.info",
						description: e.description(
							mention({ user: ctx.user.id, ping: false }),
						),
						color: 0x5865f2,
						fields: [
							{
								name: e.inlineField,
								value: e.first,
								inline: true,
							},
							{
								name: e.inlineField,
								value: e.second,
								inline: true,
							},
							{
								name: e.inlineField,
								value: e.third,
								inline: true,
							},
							{ name: e.ownLineField, value: e.ownLineValue },
							{
								name: e.anotherInlineField,
								value: e.withMarkdown,
								inline: true,
							},
						],
						thumbnail: discordCdn.avatar(1),
						image: discordCdn.avatar(2),
						footer: {
							text: e.footer,
							iconUrl: discordCdn.emoji(markers.success),
						},
						timestamp: new Date(ctx.now()),
					}),
				],
			})),
			messageSample(e.descriptionOnlyLabel, (_ctx, label) => ({
				text: label,
				embeds: [embed({ description: e.descriptionOnly })],
			})),
			messageSample(e.noColorLabel, (_ctx, label) => ({
				text: label,
				embeds: [
					embed({
						title: e.noColor,
						description: e.noColorDescription,
					}),
				],
			})),
			messageSample(e.twoLabel, (_ctx, label) => ({
				text: label,
				embeds: [
					embed({ description: e.firstEmbed, color: 0xda373c }),
					embed({ description: e.secondEmbed, color: 0x23a55a }),
				],
			})),
		];
	},
};
