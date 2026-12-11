// minesweeper: a board of spoiler tags, the top-left corner uncovered. Options in any
// order: a difficulty, a mine percentage, a size (at most 25x25), a theme, flag, group.

import { arg, command, fail, none, raw } from "../../framework";

const minesweeper = command({
	name: "minesweeper",
	slash: false,
	docs: {
		path: "/help/fun/minesweeper",
		usage: "minesweeper {Optional|options}",
		description: "Post a minesweeper board made of spoiler tags.",
		extendedDescription: `Open spoilers to uncover squares; the top-left corner is uncovered for you. By default the board is 13×15, medium, with emoji. Add any of:
- a difficulty: easy, medium, hard, veryhard, epic or ultra
- a mine percentage, like 20%
- a size, like 10x10 (at most 25x25)
- a theme: emojis, numbers or customemojis
- flag or group

Big boards can be too long for one message and fail.`,
		examples: [
			{
				in: "minesweeper 3x3 0%",
				out: `{Blockquote|⬜⬜⬜
⬜⬜⬜
⬜⬜⬜}
{Bold|3}x{Bold|3} \\| theme: {Bold|emojis} \\| difficulty: {Bold|custom} (0%) \\| 0 mines`,
			},
		],
	},
	args: {
		options: arg.words({
			description:
				"Any of: a difficulty, a mine percentage like 20%, a size like 10x10, a theme, flag, group",
		}),
	},
	requires: { fun: true },
	async run(ctx, { options }) {
		let difficulty: keyof typeof dv | undefined;
		let customvalue = 0;
		let mode: string | undefined;
		let width: number | undefined;
		let height: number | undefined;
		let flag = false;
		let group = false;
		const remainingWords = options.split(" ").filter((word) => {
			if ((difficulties as string[]).includes(word)) {
				difficulty = word as keyof typeof dv;
				return false;
			}
			if (modesl.includes(word)) {
				mode = word;
				return false;
			}
			if (word === "flag") {
				flag = true;
				return false;
			}
			if (word === "group") {
				group = true;
				return false;
			}
			const sizeMatch = /^([0-9]+)x([0-9]+)$/.exec(word);
			if (sizeMatch) {
				// the pattern has two groups
				width = Math.min(+sizeMatch[1]!, 25);
				height = Math.min(+sizeMatch[2]!, 25);
				return false;
			}
			const percentMatch = /^([0-9]+)%$/.exec(word);
			if (percentMatch) {
				difficulty = "custom";
				customvalue =
					// the pattern has one group
					Math.min(Math.max(+percentMatch[1]!, 0), 100) / 100;
				return false;
			}
			return true;
		});
		difficulty = difficulty || "medium";
		mode = mode || "emojis";
		width = width || 13;
		height = height || 15;
		if (remainingWords.join(" ").trim().length > 0) {
			const prefix = ctx.guild
				? await ctx.guild.settings.getPrefix()
				: "";
			return fail(
				raw(`Usage: \`${prefix}minesweeper [optional ${difficulties.join(
					"|",
				)} = medium] [optional ${modesl.join(
					"|",
				)} = customemojis] [optional WIDTHxHEIGHT = 10x10] [optional difficulty% = 15%]\`
> More Info: <https://interpunct.info/minesweeper>`),
			);
		}

		const generatedBoard = badMinesweeperGenerator({
			difficulty,
			mode,
			width,
			height,
			flag,
			customvalue,
			group,
		});

		const lines = generatedBoard.boardStr.split("\n").map((l) => `> ${l}`);
		lines.push(
			`**${width}**x**${height}** | theme: **${mode}** | difficulty: **${difficulty}** (${Math.round(
				(dv[difficulty] === -1 ? customvalue : dv[difficulty]) * 100,
			)}%) | ${generatedBoard.mineCount + " mines "}${
				flag ? "flag " : ""
			}${group ? "group" : ""}`,
		);
		// a big board is longer than a message can be, and fails
		await ctx.discord.send(ctx.channelId, { text: raw(lines.join("\n")) });
		return none;
	},
});

export const minesweeperCommands = [minesweeper];

const dv = {
	easy: 0.05,
	medium: 0.15,
	hard: 0.2,
	veryhard: 0.25,
	epic: 0.3,
	ultra: 0.45,
	custom: -1,
};
const difficulties: (keyof typeof dv)[] = [
	"easy",
	"medium",
	"hard",
	"veryhard",
	"epic",
	"ultra",
];

const modesl = ["numbers", "customemojis", "emojis"];

const modes: {
	[key in (typeof modesl)[number]]: [
		string,
		string,
		string,
		string,
		string,
		string,
		string,
		string,
		string,
		string,
	];
} = {
	numbers: [
		" ` ` ",
		" `1` ",
		" `2` ",
		" `3` ",
		" `4` ",
		" `5` ",
		" `6` ",
		" `7` ",
		" `8` ",
		" `X` ",
	],
	customemojis: [
		"<:0:579074398296866823>",
		"<:1:579074398141677587>",
		"<:2:579074398611570698>",
		"<:3:579074398288347138>",
		"<:4:579074398615502858>",
		"<:5:579074398670028841>",
		"<:6:579074398418501667>",
		"<:7:579074398284414992>",
		"<:8_:579074398343004162>",
		"<:b_:579074398699651072>",
	],
	emojis: [
		"⬜",
		":one:",
		":two:",
		":three:",
		":four:",
		":five:",
		":six:",
		":seven:",
		":eight:",
		"💥",
	],
};

const badMinesweeperGenerator = ({
	difficulty,
	mode,
	width,
	height,
	flag,
	customvalue,
	group,
}: {
	difficulty: keyof typeof dv;
	mode: keyof typeof modes;
	width: number;
	height: number;
	flag: boolean;
	customvalue: number;
	group: boolean;
}): { boardStr: string; mineCount: number } => {
	// eslint-disable-next-line local/no-proto-key-lookup -- mode was checked against modesl
	const v = modes[mode]!;
	let mineCount = 0;
	const vals = v;
	const w = width;
	const h = height;
	const b = dv[difficulty] === -1 ? customvalue : dv[difficulty];
	const arr: number[][] = [];
	const revealed: boolean[][] = [];
	// the indexes below are inside the board (y < h, x < w), which these loops fill
	for (let y = 0; y < h; y++) {
		arr[y] = [];
		revealed[y] = [];
		for (let x = 0; x < w; x++) {
			arr[y]![x] = Math.random() > b ? 0 : 9;
			revealed[y]![x] = false;
		}
	}
	// no mine in the top-left corner (the squares of it the board has)
	for (let y = 0; y < Math.min(h, 2); y++)
		for (let x = 0; x < Math.min(w, 2); x++) arr[y]![x] = 0;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const vta = arr[y]![x]! >= 9 ? 1 : 0;
			if (vta) mineCount++;
			for (let t = Math.max(y - 1, 0); t <= Math.min(y + 1, h - 1); t++) {
				for (
					let s = Math.max(x - 1, 0);
					s <= Math.min(x + 1, w - 1);
					s++
				) {
					arr[t]![s]! += vta;
				}
			}
		}
	}
	// reveal some tiles at the start
	{
		const floodfillNext: [number, number][] = [[0, 0]];
		while (floodfillNext.length) {
			let [y, x] = floodfillNext.shift()!;
			y = Math.max(Math.min(y, h - 1), 0);
			x = Math.max(Math.min(x, w - 1), 0);
			if (!revealed[y]![x]) {
				revealed[y]![x] = true;
				if (arr[y]![x] === 0) {
					floodfillNext.push([y + 1, x - 1]);
					floodfillNext.push([y + 1, x]);
					floodfillNext.push([y + 1, x + 1]);
					floodfillNext.push([y, x - 1]);
					floodfillNext.push([y, x + 1]);
					floodfillNext.push([y - 1, x - 1]);
					floodfillNext.push([y - 1, x]);
					floodfillNext.push([y - 1, x + 1]);
				}
			}
		}
	}
	const boardStr = arr
		.map((el, y) =>
			el
				.map((e, x) => {
					const hide = revealed[y]![x] ? "" : "||";
					const glimit = e === 0 ? 1 : 0;
					// x + 1 and x - 1 are inside the row when the bound check passes
					const groupNext =
						x < w - 1 && el[x + 1]! < glimit ? "" : "||";
					const groupPrev = x > 0 && el[x - 1]! < glimit ? "" : "||";
					return (
						(group ? groupPrev && hide : hide) +
						// e is at least 0, and capped at 9, the last of the ten
						vals[Math.min(e, 9)]! +
						(group ? groupNext && hide : hide) +
						(flag ? "||;||" : "")
					);
				})
				.join(""),
		)
		.join("\n");
	return { boardStr, mineCount };
};
