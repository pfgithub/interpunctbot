// speedrun.com integration: speedrun set / disable / rules, wr, pb,
// leaderboard. The speedrun.com API is stubbed with small fixtures.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	DEFAULT_EVERYONE,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";
import { ROUTES } from "../harness/route-names";

const API = "www.speedrun.com/api/v1";

const anyPct = {
	id: "cat-any",
	name: "Any%",
	weblink: "https://www.speedrun.com/celeste#Any",
	type: "per-game",
	rules: "Timing starts on file select.",
	players: { type: "exactly", value: 1 },
	miscellaneous: false,
	links: [],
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
		"trophy-1st": {
			uri: "https://www.speedrun.com/trophy1.png",
			width: 1,
			height: 1,
		},
	},
};
const players = [
	{
		rel: "user",
		id: "p1",
		names: { international: "Fast" },
		weblink: "https://www.speedrun.com/user/Fast",
		location: {
			country: { code: "ca", names: { international: "Canada" } },
		},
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
		id: "run" + place,
		weblink: "https://www.speedrun.com/celeste/run/run" + place,
		game: game.id,
		category: anyPct.id,
		videos: { links: [] },
		comment,
		status: { status: "verified" },
		players: [{ rel: "user", id: player, uri: "" }],
		date: "2020-01-01",
		times: { primary: "PT" + seconds + "S", primary_t: seconds },
		system: { platform: "pc", emulated: false },
		values: {},
	},
});

describe("speedrun", () => {
	const t = useBot();

	function stubApi() {
		const json = (body: unknown) => ({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(body),
		});
		const ext = t.discord.external;
		ext.set(
			`${API}/games?abbreviation=celeste&embed=categories`,
			json({
				data: [
					{ ...game, categories: { data: [anyPct, allRed, ilCat] } },
				],
			}),
		);
		ext.set(
			`${API}/games?abbreviation=nothing&embed=categories`,
			json({ data: [] }),
		);
		ext.set(
			`${API}/games/${game.id}/categories`,
			json({ data: [anyPct, allRed, ilCat] }),
		);
		ext.set(`${API}/categories/${anyPct.id}`, json({ data: anyPct }));
		for (const cat of [anyPct, allRed]) stubLeaderboard(cat);
	}

	/** Serves `cat`'s leaderboard: Fast in 1st place, Slower in 2nd. */
	function stubLeaderboard(cat: typeof anyPct) {
		t.discord.external.set(
			`${API}/leaderboards/${game.id}/category/${cat.id}?embed=category,players,game`,
			{
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					data: {
						weblink: cat.weblink,
						"video-only": false,
						timing: "realtime",
						values: {},
						links: [],
						runs: [
							run(1, "p1", 1625.5, "gg"),
							run(2, "p2", 3723.25),
						],
						category: { data: cat },
						game: { data: game },
						players: { data: players },
					},
				}),
			},
		);
	}

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		stubApi();
		return { guild, general, member, owner: guild.owner };
	}

	/** Run a command; returns what the bot posted (content, plus the embed if any). */
	async function run_(channel: FakeChannel, user: FakeUser, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: start });
		await t.discord.barrier(channel);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === channel.id,
			)
			.map((c) => {
				const b = t.discord.redact(c.body);
				// "Took N ms" varies
				const fix = (s: string) =>
					s?.replace(/Took \d+ ?ms/g, "Took N ms");
				return b.embeds?.length
					? {
							content: fix(b.content),
							embed: JSON.parse(fix(JSON.stringify(b.embeds[0]))),
						}
					: fix(b.content);
			});
	}

	async function setGame(s: ReturnType<typeof setup>) {
		const [out] = await run_(
			s.general,
			s.owner,
			"ip!speedrun set https://www.speedrun.com/celeste Any%",
		);
		expect(out).toMatch(/Default speedrun page updated/);
	}

	it("commands need a game to be set first", async () => {
		const s = setup();
		expect(await run_(s.general, s.member, "ip!wr")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:0> Speedrun commands have not been set up on this server. Set them up with \`ip!speedrun set https://speedrun.com/game Category Name\`.
			> More Info: <https://interpunct.info/speedrun>",
			]
		`);
	});

	describe("speedrun set", () => {
		it("sets the default game and category", async () => {
			const s = setup();
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/celeste any%",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Default speedrun page updated to celeste\\: any% \\(ids\\: game-celeste, cat-any\\). Took N ms.",
				]
			`);
			const [row] = await t.bot.query(
				"select speedrun_game, speedrun_category from guilds where id = ?",
				[s.guild.id],
			);
			expect(row).toEqual({
				speedrun_game: game.id,
				speedrun_category: anyPct.id,
			});
		});

		it("errors", async () => {
			const s = setup();
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/celeste",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> Give the game's speedrun.com page, then a category.
				Usage: \`ip!speedrun set <game link> <category>\`
				For example: \`ip!speedrun set https://www.speedrun.com/celeste any%\`
				[Help: speedrun set](<https://interpunct.info/help/speedrun/set>)",
				]
			`);
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/nothing Any%",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> No games found for the abbreviation \`nothing\`. Is the URL right?",
				]
			`);
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/celeste 100%",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The category 100% is not on the selected game. Valid categories are: Any%, All Red Berries.
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
		});

		it("KNOWN BUG: an abbreviation with _ shows a backslash in its code span", async () => {
			const s = setup();
			t.discord.external.set(
				`${API}/games?abbreviation=no_game&embed=categories`,
				{
					status: 200,
					contentType: "application/json",
					body: JSON.stringify({ data: [] }),
				},
			);
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/no_game Any%",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> No games found for the abbreviation \`no\\_game\`. Is the URL right?",
				]
			`);
		});

		it("a level category can't be the default: only full-game categories work", async () => {
			const s = setup();
			expect(
				await run_(
					s.general,
					s.owner,
					"ip!speedrun set https://www.speedrun.com/celeste chapter 1",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> The category chapter 1 is not on the selected game. Valid categories are: Any%, All Red Berries.
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
		});

		it("needs manage_bot", async () => {
			const s = setup();
			expect(
				await run_(
					s.general,
					s.member,
					"ip!speedrun set https://www.speedrun.com/celeste Any%",
				),
			).toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You need the **Manage Server** permission to use \`ip!speedrun set\`.",
				]
			`);
		});

		it("speedrun disable clears the game", async () => {
			const s = setup();
			await setGame(s);
			expect(await run_(s.general, s.owner, "ip!speedrun disable"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:success:0> Speedrun commands disabled.",
				]
			`);
			const [row] = await t.bot.query(
				"select speedrun_game, speedrun_category from guilds where id = ?",
				[s.guild.id],
			);
			expect(row).toEqual({
				speedrun_game: null,
				speedrun_category: null,
			});
			expect(await run_(s.general, s.member, "ip!wr")).toEqual([
				expect.stringMatching(/have not been set up/),
			]);
		});
	});

	describe("leaderboards", () => {
		it("wr (default category)", async () => {
			const s = setup();
			await setGame(s);
			expect(await run_(s.general, s.member, "ip!wr"))
				.toMatchInlineSnapshot(`
				[
				  {
				    "content": "<@<user:member>>, ​",
				    "embed": {
				      "author": {
				        "icon_url": "https://www.speedrun.com/images/flags/ca.png",
				        "name": "Fast",
				        "url": "https://www.speedrun.com/user/Fast",
				      },
				      "color": 3092790,
				      "description": "[Any%](https://www.speedrun.com/celeste#Any)
					gg
					",
				      "footer": {
				        "text": "Took N ms",
				      },
				      "thumbnail": {
				        "url": "https://www.speedrun.com/trophy1.png",
				      },
				      "title": "27m:05.500s",
				      "url": "https://www.speedrun.com/celeste/run/run1",
				    },
				  },
				]
			`);
		});

		it("wr in another category, matched case-insensitively with or without %", async () => {
			const s = setup();
			await setGame(s);
			const [out] = await run_(
				s.general,
				s.member,
				"ip!wr all red berries",
			);
			expect((out as any).embed.description).toMatch(
				/^\[All Red Berries\]/,
			);
			expect(await run_(s.general, s.member, "ip!wr chapter 1"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> The category chapter 1 is not on the selected game. Valid categories are: Any%, All Red Berries.
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
		});

		it("leaderboard <place>", async () => {
			const s = setup();
			await setGame(s);
			expect(await run_(s.general, s.member, "ip!leaderboard 2"))
				.toMatchInlineSnapshot(`
				[
				  {
				    "content": "<@<user:member>>, ​",
				    "embed": {
				      "author": {
				        "name": "Slower",
				        "url": "https://www.speedrun.com/user/Slower",
				      },
				      "color": 3092790,
				      "description": "[Any%](https://www.speedrun.com/celeste#Any)
					No comment
					",
				      "footer": {
				        "text": "Took N ms",
				      },
				      "title": "1h:02m:03.250s",
				      "url": "https://www.speedrun.com/celeste/run/run2",
				    },
				  },
				]
			`);
			expect(await run_(s.general, s.member, "ip!leaderboard 5"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> No run found in 5th place.
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
			expect(await run_(s.general, s.member, "ip!leaderboard"))
				.toMatchInlineSnapshot(`
					[
					  "<@<user:member>>, <:error:0> I need a number here, written with digits, like 25.
					Usage: \`ip!leaderboard <place> [category]\`
					For example: \`ip!leaderboard 2\`
					[Help: leaderboard](<https://interpunct.info/help/speedrun/leaderboard>)",
					]
				`);
		});

		it("pb <player>", async () => {
			const s = setup();
			await setGame(s);
			const [out] = await run_(s.general, s.member, "ip!pb fast");
			expect((out as any).embed.author).toMatchInlineSnapshot(`
				{
				  "icon_url": "https://www.speedrun.com/images/flags/ca.png",
				  "name": "Fast",
				  "url": "https://www.speedrun.com/user/Fast",
				}
			`);
			expect(await run_(s.general, s.member, "ip!pb nobody"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> No runs found for player nobody.",
				]
			`);
		});

		it("without Embed Links the result is plain text", async () => {
			const s = setup({
				botPermissions:
					Perm.ViewChannel |
					Perm.SendMessages |
					Perm.ReadMessageHistory,
			});
			s.guild.setRolePermissions(
				s.guild.everyone,
				DEFAULT_EVERYONE & ~Perm.EmbedLinks,
			);
			await setGame(s);
			expect(await run_(s.general, s.member, "ip!wr"))
				.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, By Fast <https://www.speedrun.com/user/Fast>

				https://www.speedrun.com/celeste/run/run1
				**27m:05.500s**

				[Any%](https://www.speedrun.com/celeste#Any)
					gg
				Took N ms",
				]
			`);
		});
	});

	it("speedrun rules as plain text: the footer on its own line", async () => {
		const s = setup({
			botPermissions:
				Perm.ViewChannel | Perm.SendMessages | Perm.ReadMessageHistory,
		});
		s.guild.setRolePermissions(
			s.guild.everyone,
			DEFAULT_EVERYONE & ~Perm.EmbedLinks,
		);
		await setGame(s);
		expect(await run_(s.general, s.member, "ip!speedrun rules"))
			.toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, https://www.speedrun.com/celeste#Any
			**Any%**

			Timing starts on file select.
			Took N ms",
			]
		`);
	});

	it("speedrun rules", async () => {
		const s = setup();
		await setGame(s);
		expect(await run_(s.general, s.member, "ip!speedrun rules"))
			.toMatchInlineSnapshot(`
			[
			  {
			    "content": "<@<user:member>>, ​",
			    "embed": {
			      "color": 3092790,
			      "description": "Timing starts on file select.",
			      "footer": {
			        "text": "Took N ms",
			      },
			      "title": "Any%",
			      "url": "https://www.speedrun.com/celeste#Any",
			    },
			  },
			]
		`);
		const [out] = await run_(
			s.general,
			s.member,
			"ip!speedrun rules All Red Berries%",
		);
		expect((out as any).embed.description).toBe("Collect every berry.");
	});

	it("leaderboard places that aren't whole numbers above 0", async () => {
		const s = setup();
		await setGame(s);
		expect(await run_(s.general, s.member, "ip!leaderboard 0"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> A position is required, such as \`ip!leaderboard 26\`
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
		expect(await run_(s.general, s.member, "ip!leaderboard 1.5"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> A position is required, such as \`ip!leaderboard 26\`
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
	});

	it("hints put a space after a prefix that ends in a letter", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		await t.bot.query("insert into guilds (id, prefix) values (?, ?)", [
			guild.id,
			"sr",
		]);
		t.discord.deliverGuild(guild);
		expect(await run_(general, guild.owner, "sr wr"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:owner>>, <:error:0> Speedrun commands have not been set up on this server. Set them up with \`sr speedrun set https://speedrun.com/game Category Name\`.
				> More Info: <https://interpunct.info/speedrun>",
				]
			`);
	});

	it("a category name with brackets keeps its link", async () => {
		const s = setup();
		await setGame(s);
		stubLeaderboard({ ...anyPct, name: "Any% [glitchless]" });
		const [out] = await run_(s.general, s.member, "ip!wr");
		expect((out as any).embed.description).toMatchInlineSnapshot(`
			"[Any% \\[glitchless\\]](https://www.speedrun.com/celeste#Any)
				gg
				"
		`);
	});

	it("a run by a guest (a runner without an account): their name, with no link", async () => {
		const s = setup();
		await setGame(s);
		// speedrun.com's guests have a name and no id
		const guest = { rel: "guest", name: "Visitor" };
		const first = run(1, "", 1500);
		const guestRun = {
			...first,
			run: { ...first.run, players: [{ ...guest, uri: "" }] },
		};
		t.discord.external.set(
			`${API}/leaderboards/${game.id}/category/${anyPct.id}?embed=category,players,game`,
			{
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					data: {
						runs: [guestRun],
						category: { data: anyPct },
						game: { data: game },
						players: { data: [guest] },
					},
				}),
			},
		);
		const [out] = await run_(s.general, s.member, "ip!wr");
		expect((out as any).embed.author).toEqual({ name: "Visitor" });
	});

	it("in DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect(await run_(dm, s.member, "ip!wr")).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, <:error:0> You can only use \`wr\` in a server, not in DMs.",
			]
		`);
		expect(await run_(dm, s.member, "ip!speedrun disable"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> You can only use \`speedrun disable\` in a server, not in DMs.",
				]
			`);
	});
});
