import { messages, safe } from "../../../messages";
import Info from "../../Info";
import * as nr from "../../NewRouter";

nr.addDocsWebPage(
	"/help/fun",
	"Fun",
	"fun commands",
	`{Title|Fun}\n\n{Interpunct} has a variety of fun commands.

{Heading|Configuration}
Fun commands are enabled by default.
{CmdSummary|fun}

{Heading|Misc}
{CmdSummary|ping}
{CmdSummary|time}
{CmdSummary|vote}
{CmdSummary|stats}
{CmdSummary|needle}
{CmdSummary|sendmsg}
{CmdSummary|editmsg}
{CmdSummary|viewmsgsource}
Right-click (or tap and hold) a message, then Apps → interpunct, for a menu of these: Edit on my messages, View source on any message.
{CmdSummary|remindme}
{CmdSummary|calculator}
{CmdSummary|randomword}
{CmdSummary|inspirobot}
{CmdSummary|bubblewrap}
{CmdSummary|minesweeper}
`,
);

nr.globalCommand(
	"/help/fun/ping",
	"ping",
	{
		usage: "ping",
		description: "Play a game of ping pong against {Interpunct}.",
		examples: [{ in: "ping", out: "@you, Pong!" }],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		if (Math.random() > 0.9) {
			return await info.result("\\*misses\\*");
		}
		return await info.result("Pong!");
	},
);

nr.globalCommand(
	"/help/fun/pong",
	"pong",
	{
		usage: "pong",
		description: "Play a game of pong ping against {Interpunct}.",
		examples: [{ in: "pong", out: "@you, Ping!" }],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		if (Math.random() > 0.9) {
			return await info.result("\\*misses\\*");
		}
		return await info.result("Ping!");
	},
);

nr.globalCommand(
	"/help/fun/needle",
	"needle",
	{
		usage: "needle",
		description: "Find the needle in the haystack.",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const size = 190;
		const item = Math.floor(Math.random() * size);
		await info.result(
			"Find the needle (|):\n" +
				new Array(size)
					.fill("")
					.map((_, i) => (i === item ? "|||||" : "|| ||"))
					.join(""),
		);
	},
);

nr.globalCommand(
	"/help/fun/bubblewrap",
	"bubblewrap",
	{
		usage: "bubblewrap",
		description: "Bubblewrap.",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const w = 8;
		const h = 10;

		const cx = Math.floor(Math.random() * w);
		const cy = Math.floor(Math.random() * h);
		//prettier-ignore
		await info.result(
			"​\n" +
			new Array(h)
			    .fill("")
			    .map((_, y) =>
			        new Array(w)
			            .fill("")
			            .map((_, x) =>
					(x === cx && y === cy) ? "||Pöp||" : "||Pop||",
			            ).join(" "),
			    ).join("\n"),
		);
	},
);

nr.globalCommand(
	"/help/fun/award",
	"award",
	{
		usage: "award {Required|{Atmention|who}} {Required|award text...}",
		description: "Give someone an award.",
		examples: [],
		perms: { fun: true },
	},
	nr.list(nr.a.user(), ...nr.a.words()),
	async ([user, award], info) => {
		if (!award) return await info.docs("/help/fun/award", "usage");

		const userDisplayName = info.guild
			? info.guild.members.resolve(user)?.displayName || user.username
			: user.username;

		await info.result(
			`
**=============== 🏅 =================**
${" ".repeat(
	Math.max(30 - userDisplayName.length, 0),
)}Congratulations ${user.toString()},
               You have been granted the award:
${" ".repeat(Math.max(43 - award.length, 0))}**${safe(award)}**
            for all your dedication and hard work!
**===================================**`,
		);
	},
);

nr.globalCommand(
	"/help/fun/botdev",
	"botdev",
	{
		usage: "botdev",
		description: "Get help",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		await info.error(
			`Command \`botdev\` not found, type \`${info.prefix}notdev\` for a list of commands.`,
		);
		return;
	},
);

nr.globalCommand(
	"/help/fun/notdev",
	"notdev",
	{
		usage: "botdev",
		description: "Get help",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		await info.error(
			`Command \`notdev\` not found, type \`${info.prefix}botdev\` for a list of commands.`,
		);
		return;
	},
);

const ms = (mss: number) => new Promise((r) => setTimeout(r, mss));

nr.globalCommand(
	"/help/fun/load",
	"load",
	{
		usage: "load {Optional|final message}",
		description: "Fetch results",
		examples: [],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([finalressafe], info) => {
		const prefix =
			"<@" + info.message.author.id + ">, <a:loading:682804438783492139>";
		const msg = await info.channel.send({
			content: prefix,
			...Info.msgopts,
		});
		info.message.delete().catch(() => {});
		await ms(3000);
		await msg.edit(prefix + " Just one moment...");
		await ms(6000);
		await msg.edit(
			prefix + " This is taking a bit longer than expected...",
		);
		await ms(9000);
		await msg.edit(prefix + " Please wait, fetching results...");
		await ms(12000);
		await msg.edit({
			content:
				info.message.author.toString() +
				", " +
				(messages.emoji.success + " " + finalressafe.trim() ||
					messages.emoji.failure +
						" Huh, it seems something went wrong."),
			...Info.msgopts,
		});
	},
);

nr.globalCommand(
	"/help/time",
	"time",
	{
		usage: "time {Optional|timezone}",
		description: "time",
		examples: [
			{ in: "time", out: "Fri, 18 Dec 2020 06:33:28 GMT" },
			{
				in: "time ET",
				out: "{Emoji|failure} timezones are not implemented yet :(",
			},
		],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([cmd], info) => {
		if (cmd.trim())
			return await info.error("timezones are not implemented yet :(");
		return await info.result("<t:" + Math.floor(Date.now() / 1000) + ">");
	},
);

nr.globalCommand(
	"/help/fun/color",
	"color",
	{
		usage: "color {Required|hex code}",
		description: "shows an image of a hex color",
		examples: [],
		perms: { fun: true },
	},
	nr.list(nr.a.word()),
	async ([word], info) => {
		const hexcode = word.replace("#", "");
		await info.result(
			safe`Color #${hexcode}: https://dummyimage.com/300x300/${encodeURIComponent(
				"#" + hexcode,
			)}/fff&text=${encodeURIComponent("#" + hexcode)}`,
		);
	},
);

nr.globalCommand(
	"/help/fun/play",
	"play",
	{
		usage: "play {Required|song}",
		description: "Plays a song in a fake music player",
		examples: [],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!cmd) {
			return await info.docs("/help/fun/play", "usage");
		}
		await info.message.channel.send(safe`Now playing: ${cmd}
󠀀󠀀󠀀0:01━━━━━━●─────── 0:02
󠀀󠀀󠀀⇆ㅤㅤㅤ◁ㅤㅤ❚❚ㅤㅤ▷ㅤㅤㅤ↻`);
	},
);

nr.globalCommand(
	"/help/fun/accept-all",
	"accept all",
	{
		usage: "accept all",
		description: "You made the right choice!",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		await info.success("You made the right choice!");
	},
);

function initMapping(fromstr: string, tostr: string): (str: string) => string {
	const from = [...fromstr];
	const to = [...tostr];
	if (from.length !== to.length)
		throw new Error("different mapping lengths.");

	const res: { [key: string]: string } = {};
	from.forEach((q, i) => {
		res[q] = to[i];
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

nr.globalCommand(
	"/help/fun/tiny",
	"tiny",
	{
		usage: "tiny {Required|text...}",
		description: "makes your text ᵗᶦⁿʸ",
		examples: [],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([text], info) => {
		return info.result(superscript(safe(text)));
	},
);

nr.globalCommand(
	"/help/fun/small",
	"small",
	{
		usage: "small {Required|text...}",
		description: "makes your text sᴍᴀʟʟᴄᴀᴘs",
		examples: [],
		perms: { fun: true },
	},
	nr.list(...nr.a.words()),
	async ([text], info) => {
		return info.result(smallcaps(safe(text)));
	},
);

nr.globalCommand(
	"/help/fun/vdb",
	"vdb",
	{
		usage: "vdb {Optional|command}",
		description: "runs a command in the vdb debugger",
		examples: [],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		const callcmd = (ctxt: string) => {
			if (ctxt === "help") {
				return safe`Uh oh! VDB debugging mode is not enabled. Help is not enabled.`;
			}
			if (ctxt === "apropos word") {
				return safe`if -- Execute nested commands once IF the conditional expression is non zero.
while -- Execute nested commands WHILE the conditional expression is non zero.
x -- Examine memory: x/FMT ADDRESS.`;
			}
			if (ctxt === "quit") {
				return "";
			}
			return safe`Undefined command: "${ctxt}". Try "help".`;
		};

		await info.message.channel.send(`\`\`\`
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
(vdb) ${cmd ? safe`${cmd}\n` + callcmd(cmd) + "\n(vdb) quit" : "|"}
\`\`\``);
	},
);

nr.globalCommand(
	"/help/inspirobot",
	"inspirobot",
	{
		usage: "inspirobot",
		description: "get some inspiration from inspirobot",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const txtres = await (
			await fetch("https://inspirobot.me/api?generate=true")
		).text();
		return await info.result({
			content: "\u200b",
			files: [
				{
					name: "inspiration.png",
					attachment: txtres,
				},
			],
		});
	},
);
nr.globalAlias("inspirobot", "inspireme");

nr.addDocsWebPage(
	"/help/tutorial",
	"tutorials",
	"tutorials",
	`{Title|Tutorials}
{LinkSummary|/help/tutorial/cube}`,
);

nr.addDocsWebPage(
	"/help/tutorial/cube",
	"cube",
	"making a cube in blender",
	`{Title|Making a cube in blender}
Making cubes in blender is easy and fun!

{Screenshot|https://i.imgur.com/HXoUOPN.png}

Start by downloading and installing blender (any version above 2.8). Open blender and create a new project. Next, switch to the cycles renderer.

{Screenshot|https://i.imgur.com/ukrXL1F.png}

Now it's time to modify your cube. Select your cube and navigate to the materials tab.

{Screenshot|https://i.imgur.com/0qMb8cO.png}

Try changing around some of the settings. You will notice that nothing changes. This is because your cube is being rendered in solid mode. To view the real material, switch to rendered mode.

{Screenshot|https://i.imgur.com/VLMgLkF.png}

Now you can see the cube and material changes, but everything will be noisy. If you get tired of the noise, you can switch back to solid mode.

It's time to make a floor. Click the add button and select mesh > cube to add another cube or plane.

{Screenshot|https://i.imgur.com/bmkiRGL.png}

Move and resize this cube into a floor using the tools on the side.

{Screenshot|https://i.imgur.com/5ouoDNF.png}

Congratulations, you have completed the tutorial. All that is left now is to render your cube by pressing F12. To preview how it will look before rendering, press Numpad0.

{Screenshot|https://i.imgur.com/KnYCPJW.png}

Looking a bit noisy? Enable denoise in the Layer Properties tab. Taking too long? Decrease the resolution in the Output Properties tab.`,
);

nr.globalCommand(
	"/help/fun/cube",
	"cube",
	{
		usage: "cube",
		description: "cube",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		await info.result(
			"https://i.imgur.com/HXoUOPN.png\n\n> For more info on making cubes, " +
				info.prefix +
				"tutorial cube",
		);
	},
);

nr.globalCommand(
	"/help/fun/snek",
	"snek",
	{
		usage: "snek",
		description: "snek",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		return await info.result(
			"<:snakehead:417047491062661134> <:donotridesnake:413753981186342923>",
		);
	},
);
