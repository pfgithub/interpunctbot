import { setEditInterval } from "../../editInterval";
import Info from "../../Info";
import * as nr from "../../NewRouter";
import { createTimer } from "../../lib/timer";

nr.globalCommand(
	"/help/fun/vote2",
	"vote2",
	{
		usage: "vote2 {Required|contraversial statement}",
		description: "allows other people to vote on your message",
		examples: [],
		perms: { fun: true, raw_message: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!cmd) {
			return await info.docs("/help/fun/vote2", "usage");
		}
		await Promise.all([
			info.raw_message!.react("👍"),
			info.raw_message!.react("👎"),
		]);
	},
);

/*
@Docs
Usage: ip!vote {Text|your message}
Example: ip!vote should I add a vote command to inter·punct bot?
Result: VOTE: should I add a vote command to inter·punct bot?{Newline}{Reaction|Upvote}{Reaction|Downvote}
*/
nr.globalCommand(
	"/help/fun/vote",
	"vote",
	{
		usage: "vote {Required|controversial statement}",
		description:
			"allows other people to vote on whether they agree or disagree with your statement",
		examples: [
			{
				in: "vote pineapple on pizza is good",
				out: "VOTE: pineapple on pizza is good (Votes: +143,289, Voting ended)\n{Reaction|upvote|7,543,829}{Reaction|downvote|7,400,540}", // so in discord it can show as [^ 6543643] [v 543]
			},
		],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([message], info) => {
		const msg = await info.channel.send({
			content: "VOTE: " + message,
			...Info.msgopts,
		});
		await Promise.all([msg.react("👍"), msg.react("👎")]);

		let endhandler: () => void = () => {
			throw new Error("end not handled");
		};
		const countdown = createTimer([
			60 * 1000,
			async () => {
				endhandler();
			},
		]);

		async function editMessage(over?: boolean) {
			const upvotes = (msg.reactions.resolve("👍")?.count || 1) - 1;
			const downvotes = (msg.reactions.resolve("👎")?.count || 1) - 1;
			const voteCount = upvotes - downvotes;
			const content =
				"VOTE: " +
				message +
				" (Votes: " +
				(voteCount > 0 ? "+" : "") +
				voteCount.toLocaleString("en-US") +
				", " +
				(upvotes + downvotes > 0
					? (upvotes / (upvotes + downvotes)).toLocaleString(
							"en-US",
							{
								style: "percent",
								maximumSignificantDigits: 3,
							},
						)
					: "No Votes") +
				(over ? ", Voting ended." : "") +
				")";
			if (msg.content !== content)
				await msg.edit({ content: content, ...Info.msgopts });
		}
		const msgEditInterval = setEditInterval(async () => {
			await editMessage();
		});

		const rxnh = info.handleReactions(
			msg,
			async () => {
				countdown.reset();
				//adviseMessageUpdate();
			},
			// if downvote && user upvoted, remove upvote
			// if upvote && user downvoted, remove downvote
			// the vote ends itself after 60 s without a vote; this only bounds the collector
			{ idle: 2 * 60 * 1000 },
		);
		await new Promise<void>((resolve) => (endhandler = resolve));
		msgEditInterval.end();
		rxnh.end();
		await editMessage(true);
	},
);
