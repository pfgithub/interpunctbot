// Autoban: the /autoban panel (add and remove words, who may use it, the bot without Ban
// Members), the old commands' notices, and the ban when a member joins. Its order with the
// welcome message is in member-events.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../../sim/fake-discord";
import { parseFlow, type Step, type World } from "../../sim/flow/format";
import { runFlow } from "../../sim/flow/runner";
import { Panel } from "../harness/features/panels";
import { replyTo } from "../harness/conversation";
import { sleep } from "../../src/lib/sleep";
import { textOf } from "../harness/layout";

describe("autoban", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	const WORLD: World = {
		roles: [
			{ name: "Managers", permissions: ["ManageGuild"] },
			{ name: "Banners", permissions: ["BanMembers"] },
		],
		channels: [{ name: "general" }],
		users: [
			{ name: "owner", owner: true },
			{ name: "member" },
			{ name: "manager", roles: ["Managers"] },
			{ name: "banner", roles: ["Banners"] },
		],
	};

	/**
	 * A server built from `world` with the panel steps played in #general (every one must
	 * succeed); text commands go to the same channel with cmd() and callsFor().
	 */
	async function play(steps: Step[], world: World = WORLD) {
		const flow = parseFlow({ name: "test", world, steps }, "test");
		const run = await runFlow(t.discord, flow);
		expect(
			run.failed && `${run.failed.text}: ${run.failed.error}`,
		).toBeUndefined();
		const session = run.session;
		return {
			session,
			guild: session.guild,
			channel: session.channel("general"),
			owner: session.user("owner"),
			member: session.user("member"),
		};
	}

	async function column(guildId: string, name: string): Promise<unknown> {
		const rows = await t.bot.query<Record<string, unknown>>(
			`select "${name}" as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v;
	}

	const cmd = (s: { channel: FakeChannel }, user: FakeUser, text: string) =>
		replyTo(t.discord, s.channel, user, text);

	/** A server whose guilds row starts with these columns (set before the bot sees it). */
	/** Calls that change something in this server (other test files share the bot). */
	const changesIn =
		(guild: { id: string; channels: { id: string }[] }) =>
		(c: { method: string; path: string; params: Record<string, string> }) =>
			c.method !== "GET" &&
			(c.path.includes(guild.id) ||
				guild.channels.some((ch) => ch.id === c.params.channel));

	async function seeded(columns: Record<string, string>) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = guild.addUser("member");
		const names = ["prefix", ...Object.keys(columns)];
		await t.bot.query(
			`insert into guilds (id, ${names.join(", ")}) values (?, ${names.map(() => "?").join(", ")})`,
			[guild.id, "ip!", ...Object.values(columns)],
		);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	/** The stored words (undefined: nothing stored). */
	async function words(guildId: string): Promise<unknown> {
		const v = await column(guildId, "autoban");
		if (v == null) return undefined;
		const stored = dbJson<string[] | { words: string[] }>(v);
		return Array.isArray(stored) ? stored : stored.words;
	}

	it("the old commands say the words are in /autoban, and change nothing", async () => {
		const s = setup();
		const replies: string[] = [];
		for (const text of [
			"ip!autoban add\ntwitch.tv",
			"ip!autoban list",
			"ip!autoban clear",
		])
			replies.push(await cmd(s, s.member, text));
		expect(replies).toMatchInlineSnapshot(`
			[
			  "\`ip!autoban add\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
			  "\`ip!autoban list\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
			  "\`ip!autoban clear\` has a new home. Autoban words are in one place now: </autoban:<id>> lists them, adds some and removes some.",
			]
		`);
		expect(await words(s.guild.id)).toBeUndefined();
	});

	it("/autoban: add words (blank lines, spaces and repeats dropped), list them, remove some", async () => {
		const s = await play([
			{ as: "owner", in: "general", slash: "autoban" },
			{ expect: { last: { contains: "No words yet" } } },
			{ click: "Add words" },
			{
				submit: {
					"Words, one per line":
						"  twitch.tv \n\n  *bold*  \ntwitch.tv",
				},
			},
			{
				expect: {
					last: {
						contains: "Added `twitch.tv` and `*bold*`.",
						ephemeral: true,
					},
				},
			},
		]);
		expect(await words(s.guild.id)).toEqual(["twitch.tv", "*bold*"]);
		await s.session.run({ click: "Add words" });
		await s.session.run({
			submit: { "Words, one per line": "free nitro\n*bold*" },
		});
		await s.session.run({
			expect: {
				last: {
					contains: "Added `free nitro`.\nAlready listed: `*bold*`.",
				},
			},
		});
		expect(await words(s.guild.id)).toEqual([
			"twitch.tv",
			"*bold*",
			"free nitro",
		]);
		const r = await s.session.run({
			select: ["twitch.tv", "free nitro"],
			placeholder: "Remove words",
		});
		expect(r.error).toBeUndefined();
		expect(await words(s.guild.id)).toEqual(["*bold*"]);
	}, 60_000);

	it("with more than 25 words, the Remove words menu pages through them", async () => {
		const all = Array.from({ length: 30 }, (_, i) => `word${i + 1}`);
		const s = await seeded({ autoban: JSON.stringify(all) });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!autoban",
		);
		const listed = () =>
			(panel.select("Remove words")?.options as { label: string }[]).map(
				(o) => o.label,
			);
		expect(listed()).toEqual(all.slice(0, 25));
		expect(panel.button("Words 1–25 of 30")?.disabled).toBe(true);
		expect(panel.button("Previous")?.disabled).toBe(true);
		await panel.press("Next");
		expect(listed()).toEqual(all.slice(25));
		expect(panel.button("Next")?.disabled).toBe(true);
		// a word on the second page is removed by what it says
		const word30 = (
			panel.select("Remove words")?.options as {
				label: string;
				value: string;
			}[]
		).find((o) => o.label === "word30")!;
		await panel.choose("Remove words", [word30.value]);
		expect(await words(s.guild.id)).toEqual(all.slice(0, 29));
		expect(listed()).toEqual(all.slice(25, 29));
	});

	it("Remove words offers Undo until the next press; the card's accent shows the state", async () => {
		const s = await seeded({ autoban: JSON.stringify(["a", "b", "c"]) });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!autoban",
		);
		const accents = () =>
			panel.components
				.filter((c) => c.type === 17)
				.map((c) => c.accent_color);
		expect(accents()).toEqual([0x23a55a]);
		await panel.choose("Remove words", ["a", "c"]);
		expect(await words(s.guild.id)).toEqual(["b"]);
		expect(panel.text).toContain("🗑️ Removed `a` and `c`.");
		await panel.press("Undo");
		expect(await words(s.guild.id)).toEqual(["b", "a", "c"]);
		expect(panel.text).not.toContain("Removed");
		expect(panel.button("Undo")).toBeUndefined();
		await panel.choose("Remove words", ["a", "b", "c"]);
		// no words: grey
		expect(accents()).toEqual([0x80848e]);
	});

	it("a list longer than a message can hold: the page's words, and how many more", async () => {
		// 900 words of six characters: the whole list would be past 4000 characters
		const all = Array.from(
			{ length: 900 },
			(_, i) => `w${String(i).padStart(5, "0")}`,
		);
		const s = await seeded({ autoban: JSON.stringify(all) });
		const panel = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			"ip!autoban",
		);
		expect(panel.text).toContain("**900 words:** `w00000` · `w00001` · ");
		expect(panel.text).toContain("`w00024` · and 875 more");
		expect(panel.text).not.toContain("w00025");
		await panel.press("Next");
		expect(panel.text).toContain("`w00025` · ");
		expect(panel.text).toContain("`w00049` · and 875 more");
	});

	it("a word added again in other letter case is kept once, as first written", async () => {
		const s = await play([
			{ as: "owner", in: "general", slash: "autoban" },
			{ click: "Add words" },
			{ submit: { "Words, one per line": "Free Nitro\nfree nitro" } },
		]);
		expect(await words(s.guild.id)).toEqual(["Free Nitro"]);
	}, 60_000);

	it("who may: Manage Server and Ban Members", async () => {
		const s = await play([
			{ as: "member", in: "general", slash: "autoban" },
			{ expect: { last: { contains: "Manage Server" } } },
			{ as: "banner", slash: "autoban" },
			{ expect: { last: { contains: "Manage Server" } } },
			{ as: "manager", slash: "autoban" },
			{ expect: { last: { contains: "Ban Members" } } },
			{ as: "owner", slash: "autoban" },
			{ expect: { last: { contains: "No words yet" } } },
		]);
		expect(s.session.transcript("general")).toMatchInlineSnapshot(`
			"inter·punct (only member, member used /autoban):
			  :error: You need the **Manage Server** permission to use /autoban.
			inter·punct (only banner, banner used /autoban):
			  :error: You need the **Manage Server** permission to use /autoban.
			inter·punct (only manager, manager used /autoban):
			  :error: You need the **Ban Members** permission to use /autoban.
			inter·punct (only owner, owner used /autoban):
			  ## 🚫 Autoban
			  -# inter·punct bans anyone who joins with one of these words in their name. Upper or lower case doesn't matter, and a word matches anywhere in the name. inter·punct's role must be above theirs.
			  -# No words yet, so autoban is off. Words people put in spam accounts' names, like an invite link, go well here.
			  -# Bans aren't announced anywhere yet. Choose a channel, like a channel for moderators, and inter·punct says who it banned there, with **Unban**.
			  [‹ All settings]
			  [➕ Add words]
			  ⟨select: Channel where bans are announced⟩"
		`);
	}, 60_000);

	it("says when the bot can't ban", async () => {
		await play(
			[
				{ as: "owner", in: "general", slash: "autoban" },
				{ click: "Add words" },
				{ submit: { "Words, one per line": "spam" } },
				// the panel again
				{ slash: "autoban" },
				{
					expect: {
						last: {
							contains:
								"inter·punct doesn't have **Ban Members**, so it can't ban anyone yet.",
						},
					},
				},
			],
			{ ...WORLD, botPermissions: ["SendMessages", "ViewChannel"] },
		);
	}, 60_000);

	it("bans people who join with a listed word in their name (case-insensitive), with the reason", async () => {
		const s = await seeded({
			autoban: JSON.stringify(["twitch.tv", "free nitro"]),
		});
		const start = t.discord.mark();
		const spammer = t.discord.createUser("Follow me on TWITCH.TV/xyz");
		s.guild.addMember(spammer);
		const ban = await t.discord.waitForCall(
			(c) => c.route === "PUT /guilds/:guild/bans/:user",
			{ after: start },
		);
		expect(ban.params).toEqual({ guild: s.guild.id, user: spammer.id });
		expect(ban.status).toBe(204);
		expect(ban.auditLogReason).toBe(
			"Name contains disallowed words: twitch.tv",
		);
	});

	it("doesn't ban people without listed words", async () => {
		const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
		const start = t.discord.mark();
		s.guild.addMember(t.discord.createUser("normal person"));
		await sleep(500);
		expect(t.discord.callsSince(start, changesIn(s.guild))).toEqual([]);
	});

	it("a member whose role is above the bot's: no ban attempt", async () => {
		const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
		const high = s.guild.addRole("above the bot"); // created after the bot's role: higher
		const start = t.discord.mark();
		s.guild.addMember(t.discord.createUser("twitch.tv mod"), [high]);
		await sleep(500);
		expect(t.discord.callsSince(start, changesIn(s.guild))).toEqual([]);
	});

	it("without Ban Members at join time: no ban attempt", async () => {
		const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
		const botRole = s.guild.botRole;
		s.guild.setRolePermissions(
			botRole,
			ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
		);
		const start = t.discord.mark();
		s.guild.addMember(t.discord.createUser("twitch.tv/spam"));
		await sleep(500);
		expect(t.discord.callsSince(start, changesIn(s.guild))).toEqual([]);
	});
	async function removeAll(guildId: string) {
		await t.bot.query(`update guilds set autoban = ? where id = ?`, [
			JSON.stringify([]),
			guildId,
		]);
	}

	/** The notice's text, its account age line with the time written as <time>. */
	const noticeText = (notice: Panel) =>
		t.discord.redact(notice.text).replace(/<t:\d+:R>/, "<time>");

	describe("the channel where it says who it banned", () => {
		/** A server with "twitch.tv" listed and #mods chosen on the panel. */
		async function withChannel() {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
			const mods = s.guild.addChannel("mods");
			const panel = await Panel.open(
				t.discord,
				s.channel,
				s.owner,
				"ip!autoban",
			);
			expect(panel.text).toContain("Bans aren't announced anywhere yet");
			await panel.choose("Channel where bans are announced", [mods.id]);
			expect(t.discord.redact(panel.text)).toContain(
				"When inter·punct bans someone, it says so in <#<channel:mods>>, with **Unban**.",
			);
			expect(dbJson(await column(s.guild.id, "autoban"))).toEqual({
				words: ["twitch.tv"],
				channel: mods.id,
			});
			return { ...s, mods, panel };
		}

		it("chosen on the panel; a ban is said there, and Unban lifts it", async () => {
			const s = await withChannel();
			const start = t.discord.mark();
			const spammer = t.discord.createUser("twitch.tv/spam");
			s.guild.addMember(spammer);
			const posted = await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.params.channel === s.mods.id,
				{ after: start },
			);
			expect(posted.status).toBe(200);
			expect(s.guild.bans.has(spammer.id)).toBe(true);
			const notice = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.mods).at(-1)!,
				s.owner,
			);
			expect(noticeText(notice)).toBe(
				"🚫 Banned **twitch.tv/spam** (<@<user:twitch.tv/spam>>) when they joined. Their name has “twitch.tv”.\n-# Account created <time> · ID <user:twitch.tv/spam>",
			);
			// the member's avatar beside the text
			expect(JSON.stringify(notice.components)).toContain('"type":11');
			await notice.press("Unban", s.owner);
			expect(s.guild.bans.has(spammer.id)).toBe(false);
			// the card stays, grey, with who unbanned them and when
			expect(noticeText(notice).replace(/<t:\d+:R>/, "<time>")).toBe(
				"🚫 Banned **twitch.tv/spam** (<@<user:twitch.tv/spam>>) when they joined. Their name has “twitch.tv”.\n-# Account created <time> · ID <user:twitch.tv/spam>\n-# Unbanned by <@<user:owner>> <time>. They can join again with an invite.",
			);
			expect(notice.button("Unban")).toBeUndefined();
			// Ban again bans them, and the card says who did
			await notice.press("Ban again", s.owner);
			expect(s.guild.bans.has(spammer.id)).toBe(true);
			expect(noticeText(notice).replace(/<t:\d+:R>/, "<time>")).toBe(
				"🚫 Banned **twitch.tv/spam** (<@<user:twitch.tv/spam>>). Their name has “twitch.tv”.\n-# Account created <time> · ID <user:twitch.tv/spam>\n-# Banned by <@<user:owner>> <time>",
			);
			expect(notice.button("Unban")).toBeDefined();
		});

		it("a notice from before the card carried its words: Unban reads them again", async () => {
			const s = await withChannel();
			const { user, notice } = await joinAndNotice(s, "twitch.tv/spam");
			// the button as older notices had it: the user alone
			const unban = notice.button("Unban")!;
			unban.custom_id = unban.custom_id!.replace(
				/AUTOBAN_UNBAN\|.*/,
				`AUTOBAN_UNBAN|${user.id}`,
			);
			await notice.press("Unban", s.owner);
			expect(s.guild.bans.has(user.id)).toBe(false);
			expect(noticeText(notice)).toContain("Their name has “twitch.tv”.");
		});

		it("⋯ Remove the word from autoban, with Undo", async () => {
			const s = await withChannel();
			const { notice } = await joinAndNotice(s, "twitch.tv/spam");
			const replies = await notice.press(
				"Remove “twitch.tv” from autoban",
				s.owner,
			);
			expect(await words(s.guild.id)).toEqual([]);
			expect(
				replies.map((r) => t.discord.redact(textOf(r.data ?? {}))),
			).toEqual(["🗑️ Removed “twitch.tv” from the autoban words."]);
			// the word back, from the private answer's Undo, pressed as it was sent
			const undo = new Panel(
				t.discord,
				{ ...notice.message, components: replies[0].data.components },
				s.owner,
			);
			await undo.press("Undo");
			expect(await words(s.guild.id)).toEqual(["twitch.tv"]);
			// a word no longer listed: it says so
			await removeAll(s.guild.id);
			const again = await notice.press(
				"Remove “twitch.tv” from autoban",
				s.owner,
			);
			expect(
				again.map((r) => t.discord.redact(textOf(r.data ?? {}))),
			).toEqual(["<:warning:0> “twitch.tv” isn't an autoban word now."]);
		});

		it("Ban on a notice whose ban failed", async () => {
			const s = await withChannel();
			s.guild.botRole.permissions &= ~Perm.BanMembers;
			const { user, notice } = await joinAndNotice(s, "twitch.tv/spam");
			expect(notice.button("Ban")?.style).toBe(4);
			s.guild.botRole.permissions |= Perm.BanMembers;
			await notice.press("Ban", s.owner);
			expect(s.guild.bans.has(user.id)).toBe(true);
			expect(t.discord.redact(notice.text)).toContain(
				"-# Banned by <@<user:owner>>",
			);
		});

		it("Unban needs Ban Members", async () => {
			const s = await withChannel();
			const spammer = t.discord.createUser("twitch.tv/spam");
			const start = t.discord.mark();
			s.guild.addMember(spammer);
			await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.params.channel === s.mods.id,
				{ after: start },
			);
			const notice = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.mods).at(-1)!,
				s.owner,
			);
			const replies = await notice.press("Unban", s.member);
			expect(JSON.stringify(replies)).toContain("Ban Members");
			expect(s.guild.bans.has(spammer.id)).toBe(true);
		});

		it("Unban after I lost Ban Members says to give it back, and unbans nobody", async () => {
			const s = await withChannel();
			const spammer = t.discord.createUser("twitch.tv/spam");
			const start = t.discord.mark();
			s.guild.addMember(spammer);
			await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.params.channel === s.mods.id,
				{ after: start },
			);
			const notice = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.mods).at(-1)!,
				s.owner,
			);
			s.guild.setRolePermissions(
				s.guild.botRole,
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
			);
			const replies = await notice.press("Unban", s.owner);
			expect(replies.map((r) => t.discord.redact(r.data?.content)))
				.toMatchInlineSnapshot(`
				[
				  "<:error:0> inter·punct needs the **Ban Members** permission in this server to do that. Give it to inter·punct's role in Server Settings → Roles, then try again.",
				]
			`);
			expect(s.guild.bans.has(spammer.id)).toBe(true);
		});

		it("when it can't ban them, it says so there, and why", async () => {
			const s = await withChannel();
			const high = s.guild.addRole("above the bot"); // created after the bot's role: higher
			const start = t.discord.mark();
			s.guild.addMember(t.discord.createUser("twitch.tv mod"), [high]);
			await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.params.channel === s.mods.id,
				{ after: start },
			);
			const notice = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.mods).at(-1)!,
				s.owner,
			);
			expect(noticeText(notice)).toBe(
				"⚠️ **twitch.tv mod** (<@<user:twitch.tv mod>>) joined with “twitch.tv” in their name, but inter·punct couldn't ban them. inter·punct's highest role isn't above theirs.\n-# Account created <time> · ID <user:twitch.tv mod>",
			);
			expect(
				t.discord.callsSince(start, (c) => c.route.startsWith("PUT")),
			).toEqual([]);
		});

		/** A member named `name` joins; the notice the bot then posts in #mods. */
		async function joinAndNotice(
			s: Awaited<ReturnType<typeof withChannel>>,
			name: string,
		) {
			const start = t.discord.mark();
			const user = t.discord.createUser(name);
			s.guild.addMember(user);
			await t.discord.waitForCall(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.params.channel === s.mods.id,
				{ after: start },
			);
			const notice = new Panel(
				t.discord,
				t.discord.botMessagesIn(s.mods).at(-1)!,
				s.owner,
			);
			return { user, notice, start };
		}

		it("without Ban Members, it says so there, and tries nothing", async () => {
			const s = await withChannel();
			s.guild.setRolePermissions(
				s.guild.botRole,
				ALL_PERMISSIONS & ~Perm.Administrator & ~Perm.BanMembers,
			);
			const { notice, start } = await joinAndNotice(s, "twitch.tv/spam");
			expect(noticeText(notice)).toBe(
				"⚠️ **twitch.tv/spam** (<@<user:twitch.tv/spam>>) joined with “twitch.tv” in their name, but inter·punct couldn't ban them. inter·punct doesn't have **Ban Members**.\n-# Account created <time> · ID <user:twitch.tv/spam>",
			);
			expect(
				t.discord.callsSince(start, (c) => c.route.startsWith("PUT")),
			).toEqual([]);
		});

		it("when Discord refuses the ban, it says so there", async () => {
			const s = await withChannel();
			// Ban Members taken away without the bot being told: it tries, and Discord refuses
			s.guild.botRole.permissions &= ~Perm.BanMembers;
			const { user, notice } = await joinAndNotice(s, "twitch.tv/spam");
			expect(noticeText(notice)).toBe(
				"⚠️ **twitch.tv/spam** (<@<user:twitch.tv/spam>>) joined with “twitch.tv” in their name, but inter·punct couldn't ban them. Discord refused.\n-# Account created <time> · ID <user:twitch.tv/spam>",
			);
			expect(s.guild.bans.has(user.id)).toBe(false);
		});

		it("Unban says who unbanned them in the audit log", async () => {
			const s = await withChannel();
			const { notice } = await joinAndNotice(s, "twitch.tv/spam");
			const start = t.discord.mark();
			await notice.press("Unban", s.owner);
			const [unban] = t.discord.callsSince(
				start,
				(c) => c.route === "DELETE /guilds/:guild/bans/:user",
			);
			expect(t.discord.redact(unban!.auditLogReason ?? "")).toBe(
				"Unbanned by owner (<user:owner>)",
			);
		});

		it("Unban on someone already unbanned: it says so, and the notice stays", async () => {
			const s = await withChannel();
			const { user, notice } = await joinAndNotice(s, "twitch.tv/spam");
			// a moderator lifted the ban in Discord's own settings
			s.guild.bans.delete(user.id);
			const replies = await notice.press("Unban", s.owner);
			expect(replies.map((r) => t.discord.redact(textOf(r.data ?? {}))))
				.toMatchInlineSnapshot(`
					[
					  "<:error:0> Couldn't unban them. They may be unbanned already.",
					]
				`);
			expect(notice.button("Unban")).toBeDefined();
		});

		it("a channel the bot can't post in is refused, and nothing is saved", async () => {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
			const locked = s.guild.addChannel("locked", {
				overwrites: [
					{
						id: t.discord.botUser.id,
						type: 1,
						allow: 0n,
						deny: Perm.SendMessages,
					},
				],
			});
			const panel = await Panel.open(
				t.discord,
				s.channel,
				s.owner,
				"ip!autoban",
			);
			const replies = await panel.choose(
				"Channel where bans are announced",
				[locked.id],
			);
			expect(replies.map((r) => t.discord.redact(textOf(r.data ?? {}))))
				.toMatchInlineSnapshot(`
					[
					  "<:warning:0> inter·punct can't send messages in <#<channel:locked>>. Give it **Send Messages** there, or choose another channel.",
					]
				`);
			expect(dbJson(await column(s.guild.id, "autoban"))).toEqual([
				"twitch.tv",
			]);
		});

		it("rows from before the channel (a plain list of words) still work", async () => {
			const s = await seeded({ autoban: JSON.stringify(["twitch.tv"]) });
			const panel = await Panel.open(
				t.discord,
				s.channel,
				s.owner,
				"ip!autoban",
			);
			expect(panel.text).toContain("**1 word:**");
		});
	});
});
