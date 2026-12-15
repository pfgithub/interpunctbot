// Style samples of replies and message flags: Discord replies to a message (with and
// without a ping), an edited message, a silent one, links with and without previews, and
// the reply markers as text commands send them.

import { markup, raw, reply, withWarnings } from "../../framework";
import { sampleLabel, postSample, type Topic } from "./topic";

const LINKS =
	"https://interpunct.info · https://discord.com/developers/docs/components/reference";

export const repliesTopic: Topic = {
	summary:
		"Discord replies with and without a ping, an edited message, a silent message, links with and without previews, a poll, the success and warning markers",
	async post(ctx) {
		const command = ctx.textMessage!.id; // a text command
		await postSample(ctx, {
			text: sampleLabel(
				"replies",
				1,
				"a reply to your message that doesn't ping you",
			),
			replyTo: command,
		});
		await postSample(ctx, {
			text: sampleLabel(
				"replies",
				2,
				"a reply to your message that pings you",
			),
			replyTo: command,
			replyPing: true,
		});
		const head = sampleLabel("replies", 3, "an edited message");
		const sent = await postSample(ctx, {
			text: markup`${head}\nThis is the first version.`,
		});
		await ctx.discord.edit(ctx.channelId, sent.id, {
			text: markup`${head}\nThis is the second version: Discord shows that it was edited.`,
		});
		await postSample(ctx, {
			text: markup`${sampleLabel("replies", 4, "a silent message")}\nIt notifies nobody, and Discord marks it with a bell.`,
			silent: true,
		});
		await postSample(ctx, {
			text: markup`${sampleLabel("replies", 5, "links with previews")}\n${raw(LINKS)}`,
		});
		await postSample(ctx, {
			text: markup`${sampleLabel("replies", 6, "the same links with their previews suppressed")}\n${raw(LINKS)}`,
			suppressEmbeds: true,
		});
		await postSample(ctx, {
			text: sampleLabel("replies", 7, "a poll"),
			poll: {
				question: "Which sample should the demo match first?",
				answers: [
					{ text: "Markdown", emoji: "📝" },
					{ text: "Embeds" },
					{ text: "Components v2 layouts", emoji: "🧩" },
				],
				hours: 1,
				multiselect: true,
			},
		});
		await postSample(ctx, {
			text: sampleLabel(
				"replies",
				8,
				"the next two messages: a text command's answers with the warning and success markers, as commands send them",
			),
		});
		return withWarnings(
			[
				"I saved the welcome message, but I can't send messages in #welcome. Give my role Send Messages there.",
			],
			reply(
				markup`The prefix is now ${raw("`!`")}. Try it: ${raw("`!help`")}`,
				{
					tone: "success",
				},
			),
		);
	},
};
