// Style samples of replies and message flags: Discord replies to a message (with and
// without a ping), an edited message, a silent one, links with and without previews, a
// poll, and the reply markers as text commands send them.

import { noAnswer, reply } from "../../framework";
import { messageSample, postSample, type Topic } from "./topic";

export const repliesTopic: Topic = {
	summary: (t) => t.styles.replies.summary,
	samples: (t) => {
		const r = t.styles.replies;
		return [
			messageSample(r.noPingLabel, (ctx, label) => ({
				text: label,
				replyTo: ctx.textMessage!.id, // a text command
			})),
			messageSample(r.pingLabel, (ctx, label) => ({
				text: label,
				replyTo: ctx.textMessage!.id,
				replyPing: true,
			})),
			{
				what: r.editedLabel,
				async post(ctx, label) {
					const sent = await postSample(ctx, {
						text: r.firstVersion(label),
					});
					await ctx.discord.edit(ctx.channelId, sent.id, {
						text: r.secondVersion(label),
					});
					return noAnswer;
				},
			},
			messageSample(r.silentLabel, (_ctx, label) => ({
				text: r.silent(label),
				silent: true,
			})),
			messageSample(r.previewsLabel, (_ctx, label) => ({
				text: r.links(label),
			})),
			messageSample(r.noPreviewsLabel, (_ctx, label) => ({
				text: r.links(label),
				suppressEmbeds: true,
			})),
			messageSample(r.pollLabel, (_ctx, label) => ({
				text: label,
				poll: {
					question: r.pollQuestion,
					answers: [
						{ text: r.pollMarkdown, emoji: "📝" },
						{ text: r.pollEmbeds },
						{ text: r.pollLayouts, emoji: "🧩" },
					],
					hours: 1,
					multiselect: true,
				},
			})),
			// the command's own answer, to whoever sent it, is the sample
			{
				what: r.warningLabel,
				post: async (ctx) =>
					reply(ctx.t.styles.replies.warning, { tone: "warning" }),
			},
			{
				what: r.successLabel,
				post: async (ctx) =>
					reply(ctx.t.styles.replies.success, { tone: "success" }),
			},
		];
	},
};
