// The one-line fun commands: ping and pong, needle, bubblewrap, award, the jokes (botdev,
// notdev, load, play, accept all, vdb, cube, snek), time, color, tiny and small, and
// inspirobot. All text only except ping (also /ping), and all need fun on.

import {
	arg,
	command,
	docsUsage,
	escapeLikeOldRouter,
	fail,
	none,
	raw,
	reply,
	type Ctx,
	type Requires,
} from "../../framework";
import { displayName } from "./names";

const fun: Requires = { fun: true };

/** The server's prefix, or none in DMs (where commands work without one). */
const prefixOf = async (ctx: Ctx) =>
	ctx.guild ? await ctx.guild.settings.getPrefix() : "";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The answer, or one time in ten a miss. */
const hit = (answer: string) =>
	reply(raw(Math.random() > 0.9 ? "\\*misses\\*" : answer));

const ping = command({
	name: "ping",
	docs: {
		path: "/help/fun/ping",
		usage: "ping",
		description:
			"Check that inter·punct is answering; it replies with Pong.",
		extendedDescription: "One time in ten it misses instead.",
		examples: [{ in: "ping", out: "Pong!" }],
	},
	args: {},
	requires: fun,
	run: () => hit("Pong!"),
});

const pong = command({
	name: "pong",
	slash: false,
	docs: {
		path: "/help/fun/pong",
		usage: "pong",
		description: "Reply Ping!, the other way around from ping.",
		extendedDescription: "One time in ten it misses instead.",
		examples: [{ in: "pong", out: "Ping!" }],
	},
	args: {},
	requires: fun,
	run: () => hit("Ping!"),
});

const needle = command({
	name: "needle",
	slash: false,
	docs: {
		path: "/help/fun/needle",
		usage: "needle",
		description:
			"Find the one needle hidden among the spoiler-tagged haystacks.",
		extendedDescription:
			"Open the spoilers until you find the one that shows \\|\\|\\|\\|\\|.",
		examples: [
			{
				in: "needle",
				out: "Find the needle (\\|): (then 190 spoilers, one of them the needle)",
			},
		],
	},
	args: {},
	requires: fun,
	run() {
		const size = 190;
		const item = Math.floor(Math.random() * size);
		return reply(
			raw(
				"Find the needle (|):\n" +
					Array.from({ length: size }, (_, i) =>
						i === item ? "|||||" : "|| ||",
					).join(""),
			),
		);
	},
});

const bubblewrap = command({
	name: "bubblewrap",
	slash: false,
	docs: {
		path: "/help/fun/bubblewrap",
		usage: "bubblewrap",
		description: "Post a sheet of bubble wrap to pop by opening spoilers.",
		extendedDescription: "One of the 80 bubbles says Pöp.",
		examples: [
			{
				in: "bubblewrap",
				out: "10 rows of Pop spoilers to open",
			},
		],
	},
	args: {},
	requires: fun,
	run() {
		const w = 8;
		const h = 10;
		const cx = Math.floor(Math.random() * w);
		const cy = Math.floor(Math.random() * h);
		const rows = Array.from({ length: h }, (_, y) =>
			Array.from({ length: w }, (_, x) =>
				x === cx && y === cy ? "||Pöp||" : "||Pop||",
			).join(" "),
		);
		return reply(raw("​\n" + rows.join("\n")));
	},
});

const award = command({
	name: "award",
	slash: false,
	docs: {
		path: "/help/fun/award",
		usage: "award {Required|user} {Required|award}",
		description:
			"Give someone a certificate-style award with your own text.",
		examples: [
			{
				in: "award {Atmention|owner} best owner",
				out: "Congratulations {Atmention|owner}, You have been granted the award: {Bold|best owner} for all your dedication and hard work!",
			},
		],
	},
	args: {
		user: arg.user({ description: "Who gets the award" }),
		award: arg.words({ description: "What the award is for" }),
	},
	requires: { guild: true, fun: true },
	async run(ctx, { user, award: text }) {
		if (!text) return await docsUsage(ctx, "/help/fun/award");
		const name = await displayName(ctx, ctx.guild!.id, user.id); // requires.guild
		return reply(
			raw(
				`
**=============== 🏅 =================**
${" ".repeat(Math.max(30 - name.length, 0))}Congratulations <@${user.id}>,
               You have been granted the award:
${" ".repeat(Math.max(43 - text.length, 0))}**${escapeLikeOldRouter(text)}**
            for all your dedication and hard work!
**===================================**`,
			),
		);
	},
});

/** A joke: a fake "command not found" that points to the other name. */
function notFound(name: string, other: string) {
	return command({
		name,
		slash: false,
		docs: {
			path: "/help/fun/" + name,
			usage: name,
			description: "Ask for a list of commands (it's a joke).",
			examples: [
				{
					in: name,
					out: `{Emoji|failure} Command {Code|${name}} not found, type {Code|ip!${other}} for a list of commands.`,
				},
			],
		},
		args: {},
		requires: fun,
		run: async (ctx) =>
			fail(
				raw(
					`Command \`${name}\` not found, type \`${await prefixOf(ctx)}${other}\` for a list of commands.`,
				),
			),
	});
}

const load = command({
	name: "load",
	slash: false,
	docs: {
		path: "/help/fun/load",
		usage: "load {Optional|message}",
		description:
			"Show a fake loading message for about 30 seconds, then your message.",
		extendedDescription:
			"{Interpunct} deletes your command message if it can, then edits its reply a few times before showing your text.",
		examples: [
			{
				in: "load done!",
				out: '"Just one moment...", then "This is taking a bit longer than expected...", then "Please wait, fetching results...", and after about 30 seconds: done!',
			},
		],
	},
	args: {
		text: arg.words({ description: "What to show when loading finishes" }),
	},
	requires: fun,
	async run(ctx, { text }) {
		const start = `<@${ctx.user.id}>, <a:loading:682804438783492139>`;
		const { id } = await ctx.discord.send(ctx.channelId, {
			text: raw(start),
		});
		if (ctx.textMessage)
			// without Manage Messages the command just stays
			void ctx.discord
				.deleteMessages(ctx.channelId, [ctx.textMessage.id])
				.catch(() => {});
		for (const [wait, step] of [
			[3000, " Just one moment..."],
			[6000, " This is taking a bit longer than expected..."],
			[9000, " Please wait, fetching results..."],
		] as const) {
			await sleep(wait);
			await ctx.discord.edit(ctx.channelId, id, {
				text: raw(start + step),
			});
		}
		await sleep(12000);
		await ctx.discord.edit(ctx.channelId, id, {
			text: raw(
				`<@${ctx.user.id}>, <:success_2:508840840416854026> ${text.trim()}`,
			),
		});
		return none;
	},
});

const time = command({
	name: "time",
	slash: false,
	docs: {
		path: "/help/time",
		usage: "time",
		description:
			"Show the current date and time, in each reader's own time zone.",
		extendedDescription:
			"{Interpunct} replies with a Discord timestamp, which Discord shows in each reader's time zone.",
		examples: [
			{ in: "time", out: "December 11, 2026 9:00 AM" },
			{
				in: "time ET",
				out: "{Emoji|failure} timezones are not implemented yet :(",
			},
		],
	},
	args: {
		timezone: arg.words({ description: "A time zone (not supported yet)" }),
	},
	requires: fun,
	run: (ctx, { timezone }) =>
		timezone.trim()
			? fail("timezones are not implemented yet :(")
			: reply(raw(`<t:${Math.floor(ctx.now() / 1000)}>`)),
});

const color = command({
	name: "color",
	slash: false,
	docs: {
		path: "/help/fun/color",
		usage: "color {Required|hex code}",
		description: "Show a square of a color from its hex code.",
		examples: [
			{
				in: "color #ff8800",
				out: "Color #ff8800: https://dummyimage.com/300x300/%23ff8800/fff&text=%23ff8800",
			},
		],
	},
	args: { hex: arg.word({ description: "The color, like #ff8800" }) },
	requires: fun,
	run(_ctx, { hex }) {
		const code = hex.replace("#", "");
		const url = encodeURIComponent("#" + code);
		const e = escapeLikeOldRouter;
		return reply(
			raw(
				`Color #${e(code)}: https://dummyimage.com/300x300/${e(url)}/fff&text=${e(url)}`,
			),
		);
	},
});

const play = command({
	name: "play",
	slash: false,
	docs: {
		path: "/help/fun/play",
		usage: "play {Required|song}",
		description: "Show a fake music player for the song you name.",
		extendedDescription:
			"It doesn't play anything. To play games, see {LinkDocs|/help/games}.",
		examples: [
			{
				in: "play never gonna give you up",
				out: `Now playing: never gonna give you up
0:01━━━━━━●─────── 0:02
⇆ㅤㅤㅤ◁ㅤㅤ❚❚ㅤㅤ▷ㅤㅤㅤ↻`,
			},
		],
	},
	args: { song: arg.words({ description: "The song to pretend to play" }) },
	requires: fun,
	async run(ctx, { song }) {
		if (!song) return await docsUsage(ctx, "/help/fun/play");
		await ctx.discord.send(ctx.channelId, {
			text: raw(`Now playing: ${escapeLikeOldRouter(song)}
󠀀󠀀󠀀0:01━━━━━━●─────── 0:02
󠀀󠀀󠀀⇆ㅤㅤㅤ◁ㅤㅤ❚❚ㅤㅤ▷ㅤㅤㅤ↻`),
		});
		return none;
	},
});

const acceptAll = command({
	name: "accept all",
	slash: false,
	docs: {
		path: "/help/fun/accept-all",
		usage: "accept all",
		description: "Accept all cookies, in a manner of speaking.",
		examples: [
			{
				in: "accept all",
				out: "{Emoji|success} You made the right choice!",
			},
		],
	},
	args: {},
	requires: fun,
	run: () => reply(raw("You made the right choice!"), { tone: "success" }),
});

function initMapping(fromstr: string, tostr: string): (str: string) => string {
	const from = [...fromstr];
	const to = [...tostr];
	if (from.length !== to.length)
		throw new Error("different mapping lengths.");

	const res: { [key: string]: string } = {};
	from.forEach((q, i) => {
		res[q] = to[i]!; // from and to have the same length, checked above
	});

	// eslint-disable-next-line local/no-proto-key-lookup -- single characters can't name an Object.prototype member
	return (str: string) => [...str].map((c) => res[c] || c).join("");
}

const superscript = initMapping(
	"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-",
	"ᵃᵇᶜᵈᵉᶠᵍʰᶦʲᵏˡᵐⁿᵒᵖᵠʳˢᵗᵘᵛʷˣʸᶻᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᵠᴿˢᵀᵁⱽᵂˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹·¯",
);
const smallcaps = initMapping(
	"abcdefghijklmnopqrstuvwxyz",
	"ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ",
);

const tiny = command({
	name: "tiny",
	slash: false,
	docs: {
		path: "/help/fun/tiny",
		usage: "tiny {Required|text}",
		description: "Rewrite your text in tiny superscript letters.",
		examples: [{ in: "tiny Hello World", out: "ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ" }],
	},
	args: { text: arg.words({ description: "The text to shrink" }) },
	requires: fun,
	run: (_ctx, { text }) => reply(raw(superscript(escapeLikeOldRouter(text)))),
});

const small = command({
	name: "small",
	slash: false,
	docs: {
		path: "/help/fun/small",
		usage: "small {Required|text}",
		description: "Rewrite your text in small capital letters.",
		examples: [{ in: "small Hello World", out: "Hᴇʟʟᴏ Wᴏʀʟᴅ" }],
	},
	args: { text: arg.words({ description: "The text to rewrite" }) },
	requires: fun,
	run: (_ctx, { text }) => reply(raw(smallcaps(escapeLikeOldRouter(text)))),
});

/** What the pretend debugger answers. */
function vdbAnswer(typed: string): string {
	if (typed === "help")
		return "Uh oh! VDB debugging mode is not enabled. Help is not enabled.";
	if (typed === "apropos word")
		return `if -- Execute nested commands once IF the conditional expression is non zero.
while -- Execute nested commands WHILE the conditional expression is non zero.
x -- Examine memory: x/FMT ADDRESS.`;
	if (typed === "quit") return "";
	return `Undefined command: "${escapeLikeOldRouter(typed)}". Try "help".`;
}

const vdb = command({
	name: "vdb",
	slash: false,
	docs: {
		path: "/help/fun/vdb",
		usage: "vdb {Optional|command}",
		description: "Run a command in a pretend debugger.",
		examples: [],
	},
	args: {
		typed: arg.words({
			description: "What to type at the debugger prompt",
		}),
	},
	requires: fun,
	async run(ctx, { typed }) {
		const session = typed
			? `${escapeLikeOldRouter(typed)}\n${vdbAnswer(typed)}\n(vdb) quit`
			: "|";
		await ctx.discord.send(ctx.channelId, {
			text: raw(`\`\`\`
GNU vdb (VDB) 2.4.1
Copyright (C) 2019 Free Software Foundation, Inc.
License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>
This is free software: you are free to change and redistribute it.
There is NO WARRANTY, to the extent permitted by law.
Type "show copying" and "show warranty" for details.
This VDB was configured as "x86_64-pc-btw-i-use-arch".
Type "show configuration" for configuration details.
For bug reporting instructions, please see:
<http://www.gnu.org/software/vdb/bugs/>.
Find the VDB manual and other documentation resources online at:
    <http://www.gnu.org/software/vdb/documentation/>.

For help, type "help".
Type "apropos word" to search for commands related to "word".
(vdb) ${session}\n\`\`\``),
		});
		return none;
	},
});

/** How long each request to inspirobot may take. */
const INSPIROBOT_TIMEOUT_MS = 15_000;
/** The largest image it uploads (a generated poster is well under 1 MB). */
const INSPIROBOT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * The poster at `url`, as inspirobot's API gave it. The bot fetches whatever that text
 * says, so only an https URL on inspirobot.me is taken, with no redirects, a timeout and
 * a size limit.
 */
async function inspirobotImage(url: string): Promise<Uint8Array> {
	const parsed = URL.parse(url.trim());
	if (
		parsed?.protocol !== "https:" ||
		!(
			parsed.hostname === "inspirobot.me" ||
			parsed.hostname.endsWith(".inspirobot.me")
		)
	)
		throw new Error("inspirobot: not an inspirobot.me image URL");
	const image = await fetch(parsed, {
		redirect: "error",
		signal: AbortSignal.timeout(INSPIROBOT_TIMEOUT_MS),
	});
	if (!image.ok) throw new Error(`inspirobot image: HTTP ${image.status}`);
	if (Number(image.headers.get("content-length") ?? 0) > INSPIROBOT_MAX_BYTES)
		throw new Error("inspirobot image: too large");
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of (image.body ?? []) as AsyncIterable<Uint8Array>) {
		size += chunk.byteLength;
		// leaving the loop cancels the download
		if (size > INSPIROBOT_MAX_BYTES)
			throw new Error("inspirobot image: too large");
		chunks.push(chunk);
	}
	return new Uint8Array(Buffer.concat(chunks));
}

const inspirobot = command({
	name: "inspirobot",
	slash: false,
	text: { aliases: ["inspireme"] },
	docs: {
		path: "/help/inspirobot",
		usage: "inspirobot",
		description: "Post a random inspirational poster from inspirobot.me.",
		extendedDescription: "The text form also answers to inspireme.",
		examples: [
			{
				in: "inspireme",
				out: "(an image, inspiration.png)",
			},
		],
	},
	args: {},
	requires: fun,
	async run() {
		const url = await (
			await fetch("https://inspirobot.me/api?generate=true", {
				signal: AbortSignal.timeout(INSPIROBOT_TIMEOUT_MS),
			})
		).text();
		return reply({
			text: raw("​"),
			files: [
				{ name: "inspiration.png", data: await inspirobotImage(url) },
			],
		});
	},
});

const cube = command({
	name: "cube",
	slash: false,
	docs: {
		path: "/help/fun/cube",
		usage: "cube",
		description:
			"Post a picture of a cube, with a link to the cube tutorial.",
		examples: [
			{
				in: "cube",
				out: `https://i.imgur.com/HXoUOPN.png
{Blockquote|For more info on making cubes, ip!tutorial cube}`,
			},
		],
	},
	args: {},
	requires: fun,
	run: async (ctx) =>
		reply(
			raw(
				"https://i.imgur.com/HXoUOPN.png\n\n> For more info on making cubes, " +
					(await prefixOf(ctx)) +
					"tutorial cube",
			),
		),
});

const snek = command({
	name: "snek",
	slash: false,
	docs: {
		path: "/help/fun/snek",
		usage: "snek",
		description: "Post a snake.",
		examples: [{ in: "snek", out: "two snake emoji" }],
	},
	args: {},
	requires: fun,
	run: () =>
		reply(
			raw(
				"<:snakehead:417047491062661134> <:donotridesnake:413753981186342923>",
			),
		),
});

export const simpleCommands = [
	ping,
	pong,
	needle,
	bubblewrap,
	award,
	notFound("botdev", "notdev"),
	notFound("notdev", "botdev"),
	load,
	time,
	color,
	play,
	acceptAll,
	tiny,
	small,
	vdb,
	inspirobot,
	cube,
	snek,
];
