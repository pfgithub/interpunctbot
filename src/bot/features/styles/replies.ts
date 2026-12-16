// Style samples of replies and message flags: Discord replies to a message (with and
// without a ping), an edited message, a silent one, links with and without previews, and
// the reply markers as text commands send them.

import { reply, withWarnings } from "../../framework";
import { sampleLabel, postSample, type Topic } from "./topic";

export const repliesTopic: Topic = {
	summary: (t) => t.styles.replies.summary,
	async post(ctx) {
		const t = ctx.guildT;
		const r = t.styles.replies;
		const command = ctx.textMessage!.id; // a text command
		await postSample(ctx, {
			text: sampleLabel(t, "replies", 1, r.noPingLabel),
			replyTo: command,
		});
		await postSample(ctx, {
			text: sampleLabel(t, "replies", 2, r.pingLabel),
			replyTo: command,
			replyPing: true,
		});
		const head = sampleLabel(t, "replies", 3, r.editedLabel);
		const sent = await postSample(ctx, { text: r.firstVersion(head) });
		await ctx.discord.edit(ctx.channelId, sent.id, {
			text: r.secondVersion(head),
		});
		await postSample(ctx, {
			text: r.silent(sampleLabel(t, "replies", 4, r.silentLabel)),
			silent: true,
		});
		await postSample(ctx, {
			text: r.links(sampleLabel(t, "replies", 5, r.previewsLabel)),
		});
		await postSample(ctx, {
			text: r.links(sampleLabel(t, "replies", 6, r.noPreviewsLabel)),
			suppressEmbeds: true,
		});
		await postSample(ctx, {
			text: sampleLabel(t, "replies", 7, r.pollLabel),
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
		});
		await postSample(ctx, {
			text: sampleLabel(t, "replies", 8, r.markersLabel),
		});
		// the command's own answer, to whoever sent it
		const answer = ctx.t.styles.replies;
		return withWarnings(
			[answer.warning],
			reply(answer.success, { tone: "success" }),
		);
	},
};
