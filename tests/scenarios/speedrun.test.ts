// speedrun.com integration: the /speedrun page (Choose a game, the default category, Turn
// off), /wr and its Leaderboard and Rules buttons, leaderboard, pb, and the old commands'
// notices. The speedrun.com API is stubbed with small fixtures (the world's `external`).

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { replyTo } from "../harness/conversation";
import { parseFlow, type Step, type World } from "../../sim/flow/format";
import { runFlow, type FlowSession } from "../../sim/flow/runner";
import { messageTranscript } from "../../sim/flow/view";
import { lastMessage } from "../harness/features/panels";

const API = "www.speedrun.com/api/v1";

const anyPct = {
	id: "cat-any",
	name: "Any%",
	weblink: "https://www.speedrun.com/celeste#Any",
	type: "per-game",
	rules: "Timing starts on file select.",
};
const allRed = {
	...anyPct,
	id: "cat-red",
	name: "All Red Berries",
	weblink: "https://www.speedrun.com/celeste#All_Red_Berries",
	rules: "Collect every berry.",
};
const ilCat = { ...anyPct, id: "cat-il", name: "Chapter 1", type: "per-level" };
const game = {
	id: "game-celeste",
	names: { international: "Celeste" },
	abbreviation: "celeste",
	weblink: "https://www.speedrun.com/celeste",
	assets: {
		"trophy-1st": { uri: "https://www.speedrun.com/trophy1.png" },
	},
};
const players = [
	{
		rel: "user",
		id: "p1",
		names: { international: "Fast" },
		weblink: "https://www.speedrun.com/user/Fast",
		location: { country: { code: "ca" } },
	},
	{
		rel: "user",
		id: "p2",
		names: { international: "Slower" },
		weblink: "https://www.speedrun.com/user/Slower",
	},
];
const run = (place: number, player: string, seconds: number, comment = "") => ({
	place,
	run: {
		weblink: "https://www.speedrun.com/celeste/run/run" + place,
		comment,
		players: [{ rel: "user", id: player }],
		times: { primary_t: seconds },
	},
});

/** `cat`'s leaderboard: Fast in 1st place, Slower in 2nd (or `runs`). */
const leaderboard = (
	cat: typeof anyPct,
	runs: unknown[] = [run(1, "p1", 1625.5, "gg"), run(2, "p2", 3723.25)],
	people: unknown[] = players,
) => ({
	data: {
		runs,
		category: { data: cat },
		game: { data: game },
		players: { data: people },
	},
});
const boardUrl = (cat: { id: string }) =>
	`${API}/leaderboards/${game.id}/category/${cat.id}?embed=category,players,game`;

const EXTERNAL = {
	[`${API}/games?abbreviation=celeste&embed=categories`]: {
		data: [{ ...game, categories: { data: [anyPct, allRed, ilCat] } }],
	},
	[`${API}/games?abbreviation=nothing&embed=categories`]: { data: [] },
	[`${API}/games?abbreviation=nolevels&embed=categories`]: {
		data: [{ ...game, id: "game-il", categories: { data: [ilCat] } }],
	},
	[`${API}/games/${game.id}?embed=categories`]: {
		data: { ...game, categories: { data: [anyPct, allRed, ilCat] } },
	},
	[`${API}/games/${game.id}/categories`]: { data: [anyPct, allRed, ilCat] },
	[`${API}/categories/${anyPct.id}`]: { data: anyPct },
	[`${API}/categories/${allRed.id}`]: { data: allRed },
	[boardUrl(anyPct)]: leaderboard(anyPct),
	[boardUrl(allRed)]: leaderboard(allRed),
};

const WORLD: World = {
	channels: [{ name: "general" }],
	users: [{ name: "owner", owner: true }, { name: "member" }],
	external: EXTERNAL,
};

/** Steps that set the server's game in /speedrun. */
const SET_GAME: Step[] = [
	{ as: "owner", in: "general", slash: "speedrun-setup" },
	{ click: "Choose a game" },
	{
		submit: {
			"The game's speedrun.com page": "https://www.speedrun.com/celeste",
		},
	},
];

describe("speedrun", () => {
	const t = useBot();

	/** The world with `steps` played (every one must succeed). */
	async function play(steps: Step[], world: World = WORLD) {
		const flow = parseFlow({ name: "test", world, steps }, "test");
		const r = await runFlow(t.discord, flow);
		expect(
			r.failed && `${r.failed.text}: ${r.failed.error}`,
		).toBeUndefined();
		return r.session;
	}

	/** What `user` sees in #general. */
	const shown = (s: FlowSession, user: string) =>
		s.transcript("general", user);

	/** Plays one more step as the owner in #general. */
	async function step(s: FlowSession, one: Step) {
		const r = await s.run({ as: "owner", in: "general", ...one });
		expect(r.ok ? undefined : r.error).toBeUndefined();
	}

	/** The newest message the owner sees. */
	const last = (s: FlowSession) => lastMessage(s, "general", "owner");

	/** The page as the owner sees it now (a warning may have come after it). */
	const panel = (s: FlowSession) =>
		t.discord.redact(
			s
				.messagesFor(s.channel("general"), s.user("owner"))
				.map((m) => messageTranscript(s.view(m), s.names()))
				.filter((m) => m.includes("used /speedrun"))
				.at(-1)!,
		);

	/** What the owner's open form is filled with. */
	const filled = (s: FlowSession) =>
		s.modals.get("owner")!.data.components.map((c) => c.component?.value);

	const text = (s: FlowSession, user: string, cmd: string) =>
		replyTo(t.discord, s.channel("general"), s.user(user), cmd);

	async function stored(s: FlowSession) {
		const [row] = await t.bot.query(
			"select speedrun_game, speedrun_category from guilds where id = ?",
			[s.guild.id],
		);
		// a server without a row has stored nothing
		return row ?? { speedrun_game: null, speedrun_category: null };
	}

	it("commands need a game to be chosen first", async () => {
		const s = await play([]);
		expect(await text(s, "member", "ip!wr")).toMatchInlineSnapshot(
			`"<:error:0> This server has no speedrun.com game yet. Someone with Manage Server can choose one in </speedrun-setup:<id>>."`,
		);
	});

	describe("/speedrun", () => {
		it("Choose a game: the first full-game category is the default; the menu changes it; Turn off forgets it", async () => {
			const s = await play([
				...SET_GAME,
				{ expect: { last: { contains: "Celeste" } } },
			]);
			expect(await stored(s)).toEqual({
				speedrun_game: game.id,
				speedrun_category: anyPct.id,
			});
			expect(shown(s, "owner")).toMatchSnapshot();
			const more = await play([
				...SET_GAME,
				{
					select: ["All Red Berries"],
					placeholder: "Default category",
				},
			]);
			expect(await stored(more)).toEqual({
				speedrun_game: game.id,
				speedrun_category: allRed.id,
			});
			const off = await play([
				...SET_GAME,
				{ click: "Turn off" },
				{ expect: { last: { contains: "No game yet" } } },
			]);
			expect(await stored(off)).toEqual({
				speedrun_game: null,
				speedrun_category: null,
			});
			// Turn back on, the press right after
			await off.run({ click: "Turn back on" });
			await off.run({ expect: { last: { contains: "Celeste" } } });
			expect(await stored(off)).toEqual({
				speedrun_game: game.id,
				speedrun_category: anyPct.id,
			});
		});

		it("a game that can't be used is kept on the page and in the form; the game chosen before stays", async () => {
			const page = "The game's speedrun.com page";
			const s = await play([
				{ as: "owner", in: "general", slash: "speedrun-setup" },
				{ click: "Choose a game" },
				{ submit: { [page]: "https://www.speedrun.com/nothing" } },
			]);
			expect(last(s)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /speedrun-setup):
				  ## 🏁 Speedrun
				  -# Members look up the world record with /speedrun wr, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.
				  -# No game yet, so the speedrun commands are off. Choose one to turn them on.
				  ⚠️ You typed \`https://www.speedrun.com/nothing\`. speedrun.com has no game called \`nothing\`. Check the address. The short name is the part after speedrun.com/.
				  -# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.
				  [‹ All settings]
				  [🏁 Choose a game]"
			`);
			expect(panel(s)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /speedrun-setup):
				  ## 🏁 Speedrun
				  -# Members look up the world record with /speedrun wr, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.
				  -# No game yet, so the speedrun commands are off. Choose one to turn them on.
				  ⚠️ You typed \`https://www.speedrun.com/nothing\`. speedrun.com has no game called \`nothing\`. Check the address. The short name is the part after speedrun.com/.
				  -# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.
				  [‹ All settings]
				  [🏁 Choose a game]"
			`);
			expect(await stored(s)).toEqual({
				speedrun_game: null,
				speedrun_category: null,
			});
			await step(s, { click: "Choose a game" });
			expect(filled(s)).toEqual(["https://www.speedrun.com/nothing"]);
			await step(s, { submit: { [page]: "!!!" } });
			expect(last(s)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /speedrun-setup):
				  ## 🏁 Speedrun
				  -# Members look up the world record with /speedrun wr, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.
				  -# No game yet, so the speedrun commands are off. Choose one to turn them on.
				  ⚠️ You typed \`!!!\`. Give the game's speedrun.com page, like https://www.speedrun.com/celeste, or its short name, like celeste.
				  -# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.
				  [‹ All settings]
				  [🏁 Choose a game]"
			`);
			await step(s, { click: "Choose a game" });
			await step(s, { submit: { [page]: "celeste" } });
			expect(panel(s)).not.toContain("⚠️");
			await step(s, { click: "Change game" });
			expect(filled(s)).toEqual([undefined]);
			await step(s, { submit: { [page]: "nolevels" } });
			expect(last(s)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /speedrun-setup):
				  ## 🏁 Speedrun
				  -# Members look up the world record with /speedrun wr, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.
				  **Game:** [Celeste](https://www.speedrun.com/celeste)
				  -# /speedrun wr shows its records.
				  ⚠️ You typed \`nolevels\`. That game has no full-game categories, so there are no records to show. Choose another game.
				  -# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.
				  [‹ All settings]
				  [Change game]
				  ⟨select: Default category⟩
				  [Turn off]"
			`);
			expect(panel(s)).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /speedrun-setup):
				  ## 🏁 Speedrun
				  -# Members look up the world record with /speedrun wr, and its leaderboard and rules from there. Choose the game from speedrun.com, and the category they see first.
				  **Game:** [Celeste](https://www.speedrun.com/celeste)
				  -# /speedrun wr shows its records.
				  ⚠️ You typed \`nolevels\`. That game has no full-game categories, so there are no records to show. Choose another game.
				  -# What you typed is in the form when you open it again. Until then, the speedrun commands stay as they were.
				  [‹ All settings]
				  [Change game]
				  ⟨select: Default category⟩
				  [Turn off]"
			`);
			expect(await stored(s)).toEqual({
				speedrun_game: game.id,
				speedrun_category: anyPct.id,
			});
			await step(s, { click: "Change game" });
			expect(filled(s)).toEqual(["nolevels"]);
		});

		it("a game whose full-game categories are gone since: the page says it has none", async () => {
			const s = await play(
				[
					...SET_GAME,
					{ as: "owner", slash: "speedrun-setup" },
					{ expect: { last: { contains: "Celeste" } } },
				],
				{
					...WORLD,
					external: {
						...EXTERNAL,
						// what the page reads once the game is chosen: only a level category left
						[`${API}/games/${game.id}?embed=categories`]: {
							data: { ...game, categories: { data: [ilCat] } },
						},
					},
				},
			);
			expect(s.transcript("general", "owner").split("\n").slice(-6))
				.toMatchInlineSnapshot(`
					[
					  "  **Game:** [Celeste](https://www.speedrun.com/celeste)",
					  "  -# /speedrun wr shows its records.",
					  "  -# This game has no full-game categories, so there are no records to show.",
					  "  [‹ All settings]",
					  "  [Change game]",
					  "  [Turn off]",
					]
				`);
		});

		it("needs Manage Server, and is in /settings", async () => {
			const s = await play([
				{ as: "member", in: "general", slash: "speedrun-setup" },
				{ expect: { last: { contains: "Manage Server" } } },
				{ as: "owner", slash: "settings" },
				{ click: 9 },
				{ expect: { last: { contains: "🏁 Speedrun" } } },
			]);
			expect(shown(s, "member")).toContain("Manage Server");
		});
	});

	it("the old commands say where they went, and change nothing", async () => {
		const s = await play([]);
		const replies: string[] = [];
		for (const cmd of [
			"ip!speedrun set https://www.speedrun.com/celeste any%",
			"ip!speedrun disable",
			"ip!speedrun rules",
		])
			replies.push(await text(s, "owner", cmd));
		expect(replies).toMatchInlineSnapshot(`
			[
			  "\`ip!speedrun set\` has a new home. The speedrun.com game is chosen in one place now: </speedrun-setup:<id>>, with **Choose a game**, the Default category menu and **Turn off**.",
			  "\`ip!speedrun disable\` has a new home. The speedrun.com game is chosen in one place now: </speedrun-setup:<id>>, with **Choose a game**, the Default category menu and **Turn off**.",
			  "\`ip!speedrun rules\` has a new home. A category's rules are under </speedrun wr:<id>>. Press **Rules** on its answer.",
			]
		`);
		expect(await stored(s)).toEqual({
			speedrun_game: null,
			speedrun_category: null,
		});
	});

	describe("records", () => {
		it("/wr: the record, then Leaderboard and Rules, only for whoever presses them", async () => {
			const s = await play([
				...SET_GAME,
				{ as: "member", slash: "speedrun wr" },
				{ click: "Leaderboard" },
				{ click: "Rules" },
			]);
			expect(shown(s, "member")).toMatchSnapshot();
			// the owner sees the record, not the member's leaderboard and rules
			expect(shown(s, "owner")).not.toContain("Timing starts");
		});

		it("/wr's menu shows another category's record, only to whoever picks it", async () => {
			const s = await play([
				...SET_GAME,
				{ as: "member", slash: "speedrun wr" },
				{
					select: ["All Red Berries"],
					placeholder: "Another category's record",
				},
				{
					expect: {
						last: { contains: "All Red Berries", ephemeral: true },
					},
				},
			]);
			expect(shown(s, "owner")).not.toContain("1st place · [All Red");
		});

		it("/wr in another category, matched without case or %; one the game doesn't have", async () => {
			const s = await play([
				...SET_GAME,
				{
					as: "member",
					slash: "speedrun wr",
					options: { category: "all red berries" },
				},
				{ expect: { last: { contains: "All Red Berries" } } },
			]);
			expect(
				await text(s, "member", "ip!wr chapter 1"),
			).toMatchInlineSnapshot(
				`"<:error:0> The game has no category called chapter 1. Its categories are Any%, All Red Berries."`,
			);
		});

		it("leaderboard: the top runs, or one place", async () => {
			const s = await play(SET_GAME);
			expect(await text(s, "member", "ip!leaderboard"))
				.toMatchInlineSnapshot(`
					"## 🏆 Any%
					1. [27m:05.500s](https://www.speedrun.com/celeste/run/run1) [Fast](https://www.speedrun.com/user/Fast) 🇨🇦
					2. [1h:02m:03.250s](https://www.speedrun.com/celeste/run/run2) [Slower](https://www.speedrun.com/user/Slower)"
				`);
			expect(await text(s, "member", "ip!leaderboard 2")).toContain(
				"Slower",
			);
			// a category without a place: its top runs
			expect(
				await text(s, "member", "ip!leaderboard all red berries"),
			).toContain("## 🏆 All Red Berries");
			expect(
				await text(s, "member", "ip!leaderboard 2 all red berries"),
			).toContain("Slower");
			// a place as "#2" or "2nd" too, and by its /speedrun name
			for (const typed of [
				"ip!leaderboard #2",
				"ip!leaderboard 2nd",
				"ip!speedrun leaderboard #2 all red berries",
			])
				expect(await text(s, "member", typed)).toContain("Slower");
			expect(
				await text(s, "member", "ip!leaderboard 5"),
			).toMatchInlineSnapshot(
				`"<:error:0> Nobody is in 5th place in Any%."`,
			);
			for (const place of ["0", "1.5"])
				expect(
					await text(s, "member", "ip!leaderboard " + place),
				).toMatchInlineSnapshot(
					`"<:error:0> A place is a whole number from 1, like </speedrun leaderboard:<id>> \`place:2\`."`,
				);
		});

		it("/speedrun leaderboard and /speedrun pb: a place, a runner", async () => {
			const s = await play([
				...SET_GAME,
				{
					as: "member",
					slash: "speedrun leaderboard",
					options: { place: 2 },
				},
				{ expect: { last: { contains: "Slower" } } },
				{ as: "member", slash: "speedrun leaderboard" },
				{ expect: { last: { contains: "## 🏆 Any%" } } },
				{
					as: "member",
					slash: "speedrun pb",
					options: { runner: "fast" },
				},
				{ expect: { last: { contains: "27m:05.500s" } } },
			]);
			expect(await text(s, "member", "ip!speedrun pb fast")).toContain(
				"Fast",
			);
		});

		it("pb: a runner's best, by their speedrun.com name in any case", async () => {
			const s = await play(SET_GAME);
			expect(await text(s, "member", "ip!pb fast")).toContain("Fast");
			expect(
				await text(s, "member", "ip!pb nobody"),
			).toMatchInlineSnapshot(
				`"<:error:0> There's no run in Any% by a runner called nobody. Give their speedrun.com username."`,
			);
		});

		it("leaderboard: past the top 10, how many more; a runner the board doesn't list; a category without runs", async () => {
			const many = [
				// speedrun.com left the first place's runner out of the board's players
				run(1, "gone", 1500),
				...Array.from({ length: 11 }, (_, i) =>
					run(i + 2, "p2", 1600 + i),
				),
			];
			const s = await play(SET_GAME, {
				...WORLD,
				external: {
					...EXTERNAL,
					[boardUrl(anyPct)]: leaderboard(anyPct, many),
				},
			});
			const top = await text(s, "member", "ip!leaderboard");
			expect(top.split("\n").slice(0, 3)).toMatchInlineSnapshot(`
				[
				  "## 🏆 Any%",
				  "1. [25m:00.000s](https://www.speedrun.com/celeste/run/run1) an unknown runner",
				  "2. [26m:40.000s](https://www.speedrun.com/celeste/run/run2) [Slower](https://www.speedrun.com/user/Slower)",
				]
			`);
			expect(top.split("\n").at(-1)).toMatchInlineSnapshot(
				`"-# and 2 more"`,
			);
			const empty = await play(SET_GAME, {
				...WORLD,
				external: {
					...EXTERNAL,
					[boardUrl(anyPct)]: leaderboard(anyPct, []),
				},
			});
			expect(await text(empty, "member", "ip!leaderboard"))
				.toMatchInlineSnapshot(`
					"## 🏆 Any%
					-# No runs yet."
				`);
		});

		it("Rules on a category without rules says so", async () => {
			const s = await play(
				[
					...SET_GAME,
					{ as: "member", slash: "speedrun wr" },
					{ click: "Rules" },
				],
				{
					...WORLD,
					external: {
						...EXTERNAL,
						[`${API}/categories/${anyPct.id}`]: {
							data: { ...anyPct, rules: "" },
						},
					},
				},
			);
			expect(shown(s, "member").split("\n").slice(-4))
				.toMatchInlineSnapshot(`
				[
				  "inter·punct (only member, edited, member used a component):",
				  "  ## 📜 Any% rules",
				  "  -# This category has no rules written on speedrun.com.",
				  "  [Rules on speedrun.com](<https://www.speedrun.com/celeste#Any>)",
				]
			`);
		});

		it("a category name with brackets keeps its link; a guest runner has no link", async () => {
			const odd = { ...anyPct, name: "Any% [glitchless]" };
			const guest = { rel: "guest", name: "Visitor" };
			const s = await play(SET_GAME, {
				...WORLD,
				external: {
					...EXTERNAL,
					[boardUrl(anyPct)]: leaderboard(
						odd,
						[
							{
								place: 1,
								run: {
									...run(1, "", 1500).run,
									players: [guest],
								},
							},
						],
						[guest],
					),
				},
			});
			const out = await text(s, "member", "ip!wr");
			expect(out).toContain(
				"[Any% \\[glitchless\\]](https://www.speedrun.com/celeste#Any)",
			);
			expect(out).toContain("by Visitor");
		});
	});

	it("hints put a space after a prefix that ends in a letter", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"sr",
		]);
		t.discord.deliverGuild(guild);
		expect(
			await replyTo(t.discord, general, guild.owner, "sr speedrun set x"),
		).toMatchInlineSnapshot(
			`"\`sr speedrun set\` has a new home. The speedrun.com game is chosen in one place now: </speedrun-setup:<id>>, with **Choose a game**, the Default category menu and **Turn off**."`,
		);
	});

	it("in DMs", async () => {
		const s = await play([]);
		const dm = t.discord.dmChannelFor(s.user("member"));
		expect(
			await replyTo(t.discord, dm, s.user("member"), "ip!wr"),
		).toMatchInlineSnapshot(
			`"<:error:0> You can only use \`ip!wr\` in a server, not in DMs."`,
		);
	});
});
