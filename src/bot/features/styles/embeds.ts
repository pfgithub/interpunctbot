// Style samples of legacy embeds: one with every field, and smaller ones to compare with
// plain text and components v2 layouts.

import { embed, mention, noAnswer } from "../../framework";
import { discordCdn, markers } from "./images";
import { sampleLabel, postSample, type Topic } from "./topic";

export const embedsTopic: Topic = {
	summary: (t) => t.styles.embeds.summary,
	async post(ctx) {
		const t = ctx.guildT;
		const e = t.styles.embeds;
		await postSample(ctx, {
			text: sampleLabel(t, "embeds", 1, e.everyFieldLabel),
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
						{ name: e.inlineField, value: e.first, inline: true },
						{ name: e.inlineField, value: e.second, inline: true },
						{ name: e.inlineField, value: e.third, inline: true },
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
		});
		await postSample(ctx, {
			text: sampleLabel(t, "embeds", 2, e.descriptionOnlyLabel),
			embeds: [embed({ description: e.descriptionOnly })],
		});
		await postSample(ctx, {
			text: sampleLabel(t, "embeds", 3, e.noColorLabel),
			embeds: [
				embed({ title: e.noColor, description: e.noColorDescription }),
			],
		});
		await postSample(ctx, {
			text: sampleLabel(t, "embeds", 4, e.twoLabel),
			embeds: [
				embed({ description: e.firstEmbed, color: 0xda373c }),
				embed({ description: e.secondEmbed, color: 0x23a55a }),
			],
		});
		return noAnswer;
	},
};
