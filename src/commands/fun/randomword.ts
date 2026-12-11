import Info from "../../Info";
import * as discord from "discord.js";
import * as nr from "../../NewRouter";
import * as fsync from "fs";
import { appPath } from "../../paths";
import { countEvent } from "../../usage";

const localtrophycount: { [key: string]: number } = {};

// loaded on first use: the list is large and most shards never need it
let allwords_cache: string[] | undefined;
function allwords(): string[] {
	return (allwords_cache ??= JSON.parse(
		fsync.readFileSync(appPath("words.json"), "utf-8"),
	) as string[]);
}

function trophyprint(count: number) {
	if (count === 0) return "0";
	return "🏆".repeat(count);
}

nr.globalCommand(
	"/help/fun/randomword",
	"randomword",
	{
		usage: "randomword",
		description: "the first person to type it wins",
		examples: [
			{
				in: "randomword",
				out: "{Screenshot|https://i.imgur.com/dWOoTBM.png}",
			},
		],
		perms: { fun: true, slash_do_not_interact: true },
	},
	nr.passthroughArgs,
	async ([requested_word], info) => {
		if (requested_word && !info.raw_interaction) {
			return await info.docs("/help/fun/randomword", "usage");
		}
		if (requested_word && info.raw_interaction) {
			const trophy_count = localtrophycount[info.message.author.id] || 0;
			if (trophy_count < 5) {
				return await info.raw_interaction.replyHiddenHideCommand(
					"You need 5 trophies to set the word.",
				);
			}
			localtrophycount[info.message.author.id] -= 5;
		}
		if (info.raw_interaction) {
			if (requested_word) {
				await info.raw_interaction.replyHiddenHideCommand(
					"Sending your custom word",
				);
				await info.message.channel.send({
					content:
						info.message.author.toString() +
						" used /randomword with a custom word",
					...Info.msgopts,
				});
			} else {
				await info.raw_interaction.accept();
			}
		}

		const msg = info.message;

		const rword =
			requested_word ||
			((words) => words[(Math.random() * words.length) >> 0])(allwords());
		await msg.channel.send({
			content: "Quick, type the word!",
			files: [
				{
					name: "type.png",
					attachment:
						"https://dummyimage.com/400x100/000/fff.png&text=" +
						encodeURIComponent(rword),
				},
			],
		});
		const start = new Date().getTime();
		// guesses are matched on the messages' text (Message Content intent)
		countEvent("message_content", "word_game", info.guild?.id);
		const collectr = new discord.MessageCollector(msg.channel, {
			filter: (m) => m.content.toLowerCase() === rword.toLowerCase(),
			time: 10_000,
		});
		let guessed = false;

		const clxtrnded = async () => {
			if (guessed) return;
			const mytrphies = (localtrophycount["MEMEME"] || 0) + 1;
			localtrophycount["MEMEME"] = mytrphies;
			await msg.channel.send({ content: rword, ...Info.msgopts });
			await msg.channel.send({
				content:
					"Ha! I win\nMy trophy collection: " +
					trophyprint(mytrphies),
				...Info.msgopts,
			});
		};
		collectr.on("end", () => {
			clxtrnded().catch(() => {});
		});
		const clxtrclxted = async (msg_: discord.Message) => {
			countEvent("message_content", "word_game_guess", info.guild?.id);
			const finalmsg = msg_;
			guessed = true;
			collectr.stop();
			const time = new Date().getTime() - start;
			localtrophycount[finalmsg.author.id] =
				(localtrophycount[finalmsg.author.id] || 0) + 1;
			const tc = localtrophycount[finalmsg.author.id];
			// the collector only collects from msg.channel
			await msg.channel.send({
				...Info.msgopts,
				content:
					"Congrats " +
					finalmsg.author.toString() +
					", you typed it first in " +
					time +
					"ms." +
					(tc > 1
						? "\nYour trophies this session: " + trophyprint(tc)
						: " Here is your prize: 🏆"),
			});
			await finalmsg.react("🏆");
		};
		collectr.on("collect", (msg_) => {
			clxtrclxted(msg_).catch(() => {});
		});
		// only after the handlers are registered: a guess that arrives while
		// this request is in flight must not be dropped
		await msg.channel.sendTyping();
		return;
	},
);
nr.globalAlias("randomword", "random word");
nr.globalAlias("randomword", "randword");
nr.globalAlias("randomword", "rw");
