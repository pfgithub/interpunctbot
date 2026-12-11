import * as nr from "../../NewRouter";
import { a, AP } from "../argumentparser";
import { queueEvent } from "../../fancy/lib/TimedEventsAt2";

nr.addErrorDocsPage("/help/fun/timer/too-long", {
	overview:
		"That timer is too long. If you need a time longer than 1 hour, use {Command|remindme}.",
	detail: "",
	mainPath: "/help/fun",
});

// nr.globalCommand(
// 	"/help/fun/timer",
// 	"timer",
// 	{
// 		usage: "timer {Required|{Duration}}",
// 		description:
// 			"set a short timer. use {Command|remindme} for long times.",
// 		examples: [],
// 	},
// 	nr.list(nr.a.duration()),
// 	async ([tms], info) => {
// 		if (tms > 1 * 60 * 60 * 1000)
// 			// 1hr
// 			return await info.docs("/help/fun/timer/too-long", "error");
//
// 		const message = await info.channel.send(
// 			"<a:loading:682804438783492139> Starting timer...",
// 		);
//
// 		const time = () => new Date().getTime();
// 		let start = 0;
// 		let paused: undefined | { ms: number };
//
// 		const rxnh = info.handleReactions(
// 			message,
// 			async (rx, ur) => {
// 				if (info.message.author.id !== ur.id) return;
// 				if (rx.emoji.name === "⏹️") {
// 					return rxnh.end();
// 				}
// 				if (rx.emoji.name === "⏸️") {
// 					if (!paused) paused = { ms: time() - start };
// 					return;
// 				}
// 			},
// 			async (rx, ur) => {
// 				if (info.message.author.id !== ur.id) return;
// 				if (rx.emoji.name === "⏸️") {
// 					if (paused) {
// 						start = time() - paused.ms;
// 						paused = undefined;
// 					}
// 					return;
// 				}
// 			},
// 		);
//
// 		await message.react("⏸️");
// 		await message.react("⏹️");
//
// 		start = time();
// 		const ei = setEditInterval(async () => {
// 			const nmc =
// 				(paused ? "**Paused**. " : "") +
// 				durationFormat(
// 					paused ? tms - paused.ms : tms - (time() - start),
// 				) +
// 				" remaining.";
// 			if (message.content === nmc) return;
// 			await message.edit(nmc);
// 		});
//
// 		await rxnh.done;
// 		ei.end();
// 		await message.edit("Timer over.");
// 		await info.success("Time up.");
//      // todo is: timer unpausing, update immediately after clicking reaction (with ratelimit), alert when timer is over (with settimeout that gets stopped and resumed on pause), don't allow infinite pause
// 	},
// );

nr.globalCommand(
	"/help/fun/remindme",
	"remindme",
	{
		usage: "remindme {Duration|when} {Optional|message}",
		description:
			"{Interpunct} will pm you with your reminder after the specified time runs out",
		examples: [
			{
				in: "remindme 10 years has ipv3 released yet?",
				out: "{Emoji|success} Reminder set for 10 years.",
			},
		],
		perms: { fun: true, raw_message: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		const ap = await AP(
			{ cmd, info, help: "/help/fun/remindme" },
			a.duration(),
			...a.words(),
		);
		if (!ap) return;
		const [delay, message] = ap.result;
		if (info.guild == null) {
			// timed events are tied to a guild (error reports, data deletion)
			return await info.error("remindme is not supported in PMs");
		}

		await queueEvent(
			{
				for_guild: info.guild.id,
				search: "REMINDME:" + info.message.author.id,
				content: {
					kind: "send_pm",
					user_id: info.message.author.id,
					message: `Reminder: ${info.raw_message!.url}\n${message
						.split("\n")
						.map((l) => "> " + l)
						.join("\n")}`,
				},
			},
			delay,
		);

		const restime = new Date().getTime() + delay;

		await info.success(
			"Reminder set for <t:" +
				Math.floor(restime / 1000) +
				"> (<t:" +
				Math.floor(restime / 1000) +
				":R>)",
		);
	},
);
