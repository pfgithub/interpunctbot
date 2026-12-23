// pinbottom: a message the bot keeps at the bottom of a channel by posting it again after
// new messages. It's set in a panel (`/pinbottom`, `ip!pinbottom`, or /settings): each
// channel's message with Edit and Stop, and Keep a message at the bottom (a form: the channel
// and the text). Who may put pings in it is also in security.test.ts. Story:
// demo/flows/story-pinbottom.json.

import { describe, expect, it, vi } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { Perm, type FakeChannel } from "../../sim/fake-discord";
import { FlowSession } from "../../sim/flow/runner";
import type { Step, World } from "../../sim/flow/format";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { waitForBot } from "../../sim/fake-discord/waiting";
import { formValue, lastMessage, Panel } from "../harness/features/panels";
import { textOf } from "../harness/layout";

const WORLD: World = {
	roles: [{ name: "Mod", permissions: ["ManageGuild"] }],
	channels: [{ name: "general" }, { name: "other" }],
	users: [
		{ name: "owner", owner: true },
		{ name: "mod", roles: ["Mod"] },
		{ name: "member" },
	],
};

describe("pinbottom", () => {
	// timers 20× faster: pinbottom's 5 s between copies takes 0.25 s
	const t = useBot({
		timerScale: 20,
	});

	/** A guild of WORLD; `steps` (each must succeed) are played in it. */
	async function setup(...steps: Step[]) {
		const s = new FlowSession(t.discord, WORLD);
		const started = await s.start();
		expect(started.filter((r) => !r.ok)).toEqual([]);
		await play(s, ...steps);
		return s;
	}
	async function play(s: FlowSession, ...steps: Step[]) {
		for (const step of steps) {
			const r = await s.run(step);
			expect(r.ok && !r.timedOut, `${r.text}: ${r.error}`).toBe(true);
		}
	}
	/** Open the panel as `as` in #general and keep `text` at the bottom of `channel`. */
	const keep = (channel: string, text: string, as = "owner"): Step[] => [
		{ as, in: "general", slash: "pinbottom" },
		{ click: "Keep a message at the bottom" },
		{ submit: { Channel: [channel], Message: text } },
	];

	/** Someone chats in `channel`; what the bot posts and deletes there in answer. */
	async function chat(s: FlowSession, channel: FakeChannel) {
		const start = t.discord.mark();
		t.discord.userSends(channel, s.user("member"), "chat");
		await t.discord.barrier(channel);
		return botActivity(start, channel);
	}
	function botActivity(start: number, channel: FakeChannel) {
		return t.discord
			.callsSince(
				start,
				(c) =>
					(c.route === ROUTES.postMessage ||
						c.route === ROUTES.deleteMessage) &&
					c.params.channel === channel.id,
			)
			.map((c) =>
				c.route === ROUTES.postMessage
					? "post: " + c.body.content
					: "delete",
			);
	}
	/** The bot's messages in #general that `as` sees (the panel and its warnings). */
	const seen = (s: FlowSession, as: string) =>
		t.discord.redact(s.transcript("general", as));

	it("saving posts the message at once; the panel lists it", async () => {
		const s = await setup();
		const other = s.channel("other");
		const start = t.discord.mark();
		await play(s, ...keep("other", "rules"));
		expect(botActivity(start, other)).toEqual(["post: rules"]);
		expect(seen(s, "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /pinbottom):
			  ## 📌 Pinned at the bottom
			  -# A message inter·punct posts again after each new message in its channel, so it's always the last one. Each card says how long inter·punct waits between posts, and **Edit** changes the wait.
			  **#other**
			  > rules
			  -# Posted again at most once every 5 seconds.
			  [‹ All settings]
			  [Edit]
			  [Stop]
			  [📌 Keep a message at the bottom]"
		`);
		// within 5 s of that post, a message posts it again once the 5 s are over
		const chatted = t.discord.mark();
		expect(await chat(s, other)).toEqual([]);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.channel === other.id,
			{ after: chatted },
		);
		await waitForBot(t.discord);
		expect(botActivity(chatted, other)).toEqual(["post: rules", "delete"]);
		expect(t.discord.botMessagesIn(other).map((m) => m.content)).toEqual([
			"rules",
		]);
	}, 30_000);

	it("a channel the bot can't post in is saved with a warning, and not posted; mentions the setter can't make are taken out, with a warning", async () => {
		const s = await setup();
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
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
		await play(s, ...keep("locked", "@here rules", "mod"), {
			expect: {
				last: { contains: "inter·punct can't send messages in" },
			},
		});
		expect(t.discord.botMessagesIn(locked)).toEqual([]);
		const other = s.channel("other");
		await play(s, ...keep("other", "@here rules", "mod"), {
			expect: { last: { contains: "The mentions were taken out" } },
		});
		expect(t.discord.botMessagesIn(other).map((m) => m.content)).toEqual([
			"rules",
		]);
	}, 30_000);

	it("a message that's only mentions the setter can't make is refused: nothing would be left", async () => {
		const s = await setup();
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		await play(s, ...keep("other", "@everyone", "mod"), {
			expect: { last: { contains: "Write the message to keep." } },
		});
		expect(t.discord.botMessagesIn(s.channel("other"))).toEqual([]);
		expect(seen(s, "mod")).toContain("No messages kept at the bottom yet.");
	}, 30_000);

	it("a channel the presser can't send in is saved with a warning; the page says why, and it isn't posted until someone who can saves it", async () => {
		const s = await setup();
		const modRole = s.guild.roles.find((r) => r.name === "Mod")!;
		const hidden = s.guild.addChannel("hidden", {
			overwrites: [
				{
					id: modRole.id,
					type: 0,
					allow: 0n,
					deny: Perm.ViewChannel | Perm.SendMessages,
				},
			],
		});
		await play(s, ...keep("hidden", "rules", "mod"));
		expect(seen(s, "mod")).toMatchInlineSnapshot(`
			"inter·punct (only mod, edited, mod used /pinbottom):
			  ## 📌 Pinned at the bottom
			  -# A message inter·punct posts again after each new message in its channel, so it's always the last one. Each card says how long inter·punct waits between posts, and **Edit** changes the wait.
			  **#hidden**
			  > rules
			  -# Posted again at most once every 5 seconds.
			  ⚠️ Whoever saved it last can't send messages in #hidden, so inter·punct doesn't post it there for them. Someone who can has to save it. Until then, it isn't posted.
			  [‹ All settings]
			  [Edit]
			  [Stop]
			  [📌 Keep a message at the bottom]
			inter·punct (only mod, mod used a component):
			  :warning: You can't send messages in #hidden, so inter·punct won't post there for you. Choose another channel.
			  Saved as you wrote it, but it isn't posted until that's fixed."
		`);
		expect(t.discord.botMessagesIn(hidden)).toEqual([]);
		expect(await chat(s, hidden)).toEqual([]);
		// the owner can send there: saved by them, it's posted
		await play(
			s,
			{ as: "owner", in: "general", slash: "pinbottom" },
			{ click: "Edit" },
			{ submit: {} },
		);
		expect(t.discord.botMessagesIn(hidden).map((m) => m.content)).toEqual([
			"rules",
		]);
	}, 30_000);

	it("a message longer than a message holds is saved as typed, with a warning; the page says why, the form has it again, and it isn't posted", async () => {
		const s = await setup();
		const other = s.channel("other");
		const typed = "b".repeat(2500);
		await play(s, ...keep("other", typed));
		expect(lastMessage(s, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: That's too long. A message holds 2000 characters, and this one comes to 2500.
			  Saved as you wrote it, but it isn't posted until that's fixed."
		`);
		expect(seen(s, "owner")).toContain(
			"⚠️ That's too long. A message holds 2000 characters, and this one comes to 2500. Until then, it isn't posted.",
		);
		expect(t.discord.botMessagesIn(other)).toEqual([]);
		expect(await chat(s, other)).toEqual([]);
		const panel = await Panel.open(
			t.discord,
			s.channel("general"),
			s.user("owner"),
			"ip!pinbottom",
		);
		await panel.press("Edit");
		expect(formValue(panel.form, "message")).toBe(typed);
		expect(formValue(panel.form, "channel")).toEqual([other.id]);
	}, 30_000);

	it("a longer wait between posts: the page shows it, and a message within it posts once it's over", async () => {
		const s = await setup();
		const other = s.channel("other");
		await play(
			s,
			{ as: "owner", in: "general", slash: "pinbottom" },
			{ click: "Keep a message at the bottom" },
			{
				submit: {
					Channel: ["other"],
					Message: "rules",
					"Wait between posts": "30 seconds",
				},
			},
		);
		expect(seen(s, "owner")).toContain(
			"> rules\n  -# Posted again at most once every 30 seconds.",
		);
		// 5 s (0.25 s here) is past, 30 s (1.5 s here) isn't: nothing yet
		await sleep(400);
		const chatted = t.discord.mark();
		expect(await chat(s, other)).toEqual([]);
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.deleteMessage &&
				c.params.channel === other.id,
			{ after: chatted, timeout: 5000 },
		);
		expect(botActivity(chatted, other)).toEqual(["post: rules", "delete"]);
		// the form has it chosen; choosing 5 seconds again shows that wait
		await play(
			s,
			{ click: "Edit" },
			{ submit: { "Wait between posts": "5 seconds" } },
		);
		expect(seen(s, "owner")).toContain(
			"> rules\n  -# Posted again at most once every 5 seconds.",
		);
	}, 30_000);

	it("a channel that isn't a text channel is saved with a warning, and not posted", async () => {
		const s = await setup();
		const voice = s.guild.addChannel("voice", { type: 2 });
		await play(s, ...keep("voice", "rules"), {
			expect: {
				last: {
					contains: "isn't a text channel. Choose another channel.",
				},
			},
		});
		expect(t.discord.botMessagesIn(voice)).toEqual([]);
	}, 30_000);

	it("a channel the bot can't see is saved with a warning, and not posted", async () => {
		const s = await setup();
		const hidden = s.guild.addChannel("hidden", {
			overwrites: [
				{
					id: t.discord.botUser.id,
					type: 1,
					allow: 0n,
					deny: Perm.ViewChannel,
				},
			],
		});
		await play(s, ...keep("hidden", "rules"));
		expect(lastMessage(s, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: inter·punct can't see #hidden. Give it **View Channel** and **Send Messages** there, or choose another channel.
			  Saved as you wrote it, but it isn't posted until that's fixed."
		`);
		expect(t.discord.botMessagesIn(hidden)).toEqual([]);
	}, 30_000);

	it("a channel deleted while the form was open: saved with a warning, and not posted", async () => {
		const s = await setup();
		const other = s.channel("other");
		const [open, click] = keep("other", "rules");
		await play(s, open!, click!);
		t.discord.userDeletesChannel(other);
		await play(s, { submit: { Channel: [other.id], Message: "rules" } });
		expect(lastMessage(s, "general", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: That channel is gone. Choose another channel.
			  Saved as you wrote it, but it isn't posted until that's fixed."
		`);
		expect(t.discord.botMessagesIn(other)).toEqual([]);
	}, 30_000);

	it("Edit: saving posts the new text in place of the old copy", async () => {
		const s = await setup(...keep("other", "first"));
		const other = s.channel("other");
		const start = t.discord.mark();
		await play(s, { click: "Edit" }, { submit: { Message: "second" } });
		expect(botActivity(start, other)).toEqual(["post: second", "delete"]);
		expect(t.discord.botMessagesIn(other).map((m) => m.content)).toEqual([
			"second",
		]);
	}, 30_000);

	it("Stop: it stops, and its last copy is deleted", async () => {
		const s = await setup(...keep("other", "rules"));
		const other = s.channel("other");
		const start = t.discord.mark();
		await play(s, { click: "Stop" });
		expect(botActivity(start, other)).toEqual(["delete"]);
		expect(seen(s, "owner")).toContain("🗑️ Stopped the message in #other.");
		expect(seen(s, "owner")).toContain(
			"No messages kept at the bottom yet.",
		);
		// past the 5 s window of the last copy (0.25 s at this timerScale)
		await sleep(350);
		expect(await chat(s, other)).toEqual([]);
		expect(t.discord.botMessagesIn(other)).toEqual([]);
	}, 30_000);

	it("Undo after Stop keeps the message again, with its wait, and posts it", async () => {
		const s = await setup(
			{ as: "owner", in: "general", slash: "pinbottom" },
			{ click: "Keep a message at the bottom" },
			{
				submit: {
					Channel: "other",
					Message: "rules",
					"Wait between posts": "30 seconds",
				},
			},
		);
		const other = s.channel("other");
		await play(s, { click: "Stop" });
		const start = t.discord.mark();
		await play(s, { click: "Undo" });
		expect(botActivity(start, other)).toEqual(["post: rules"]);
		expect(seen(s, "owner")).toContain(
			"> rules\n  -# Posted again at most once every 30 seconds.",
		);
		expect(seen(s, "owner")).not.toContain("Undo");
		// another message kept there meanwhile: Undo leaves it
		await play(
			s,
			{ click: "Stop" },
			...keep("other", "new rules"),
			{ click: "Undo", on: { contains: "Stopped the message" } },
			{
				expect: {
					last: {
						contains: "has another message kept at the bottom now",
					},
				},
			},
		);
		expect(t.discord.botMessagesIn(other).map((m) => m.content)).toEqual([
			"new rules",
		]);
	}, 30_000);

	it("Stop while a copy is being posted: that copy is deleted when it lands", async () => {
		const s = await setup(...keep("other", "rules"));
		const other = s.channel("other");
		// past the 5 s throttle (0.25 s at this timerScale), so the next message posts a copy at once
		await sleep(350);
		// the copy's send takes 0.6 s: Stop comes while it's on its way
		t.discord.latency.set({ routes: { [ROUTES.postMessage]: 600 } });
		t.discord.userSends(other, s.user("member"), "chat");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage && c.params.channel === other.id,
		);
		await play(s, { click: "Stop" });
		// the copy has landed and been handled
		await waitForBot(t.discord);
		t.discord.latency.set({ routes: {} });
		expect(seen(s, "owner")).toContain(
			"No messages kept at the bottom yet.",
		);
		// the copy that landed after Stop is deleted again
		expect(t.discord.botMessagesIn(other)).toEqual([]);
	}, 30_000);

	it("a message while a copy is being posted, past the window's end: posted again once that copy has landed", async () => {
		const s = await setup(...keep("other", "rules"));
		const other = s.channel("other");
		// past the 5 s window (0.25 s at this timerScale)
		await sleep(350);
		// the copy's send takes 0.6 s: the window ends while it's on its way
		t.discord.latency.set({ routes: { [ROUTES.postMessage]: 600 } });
		const start = t.discord.mark();
		t.discord.userSends(other, s.user("member"), "first");
		await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage && c.params.channel === other.id,
			{ after: start },
		);
		t.discord.userSends(other, s.user("member"), "second");
		// the second copy has been posted and the first deleted
		await vi.waitFor(
			() => expect(botActivity(start, other)).toHaveLength(4),
			{ timeout: 5000 },
		);
		await waitForBot(t.discord);
		t.discord.latency.set({ routes: {} });
		// one copy after "first"; the one after "second" waits for it, then replaces it
		expect(botActivity(start, other)).toEqual([
			"post: rules",
			"delete",
			"post: rules",
			"delete",
		]);
		expect(t.discord.botMessagesIn(other).map((m) => m.content)).toEqual([
			"rules",
		]);
	}, 30_000);

	it("Stop removes the channel from the stored settings", async () => {
		const s = await setup(...keep("other", "rules"));
		await play(s, { click: "Stop" });
		const row = (
			await t.bot.query<{ pinbottom: unknown }>(
				"select pinbottom from guilds where id = ?",
				[s.guild.id],
			)
		)[0]!;
		expect(dbJson(row.pinbottom)).toEqual({});
	}, 30_000);

	it("past four channels, the list pages them and jumps to a channel", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const channels = Array.from({ length: 10 }, (_, i) =>
			guild.addChannel(`rules-${i + 1}`),
		);
		await t.bot.query(
			"insert into guilds (id, prefix, pinbottom) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify(
					Object.fromEntries(
						channels.map((c) => [c.id, { message: "rules" }]),
					),
				),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(general, guild.owner, "ip!pinbottom");
		const panel = await t.discord.waitForBotMessage(general, {
			after: start,
		});
		const text = t.discord.redact(textOf(panel.body));
		expect(text.match(/\*\*<#/g)).toHaveLength(4);
		expect(JSON.stringify(panel.body)).toContain("Page 1 of 3");
		expect(JSON.stringify(panel.body)).toContain("#rules-10");
	});

	it("a message stored without its mentions (older configs), whose last copy is gone, keeps working", async () => {
		t.discord.allowPings(); // the role ping is the point
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const role = guild.addRole("readers");
		const member = guild.addUser("member");
		await t.bot.query(
			"insert into guilds (id, prefix, pinbottom) values (?, 'ip!', ?)",
			[
				guild.id,
				JSON.stringify({
					[general.id]: {
						message: `Read the rules, <@&${role.id}>`,
						lastCopy: "123456789012345678",
					},
				}),
			],
		);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(general, member, "chat");
		await t.discord.barrier(general);
		// (deleting the gone copy fails quietly)
		const posts = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage &&
				c.params.channel === general.id,
		);
		expect(
			posts.map((c) => [
				t.discord.redact(c.body.content),
				t.discord.redact(c.body.allowed_mentions),
			]),
		).toEqual([
			[
				"Read the rules, <@&<role:readers>>",
				{ parse: [], users: [], roles: ["<role:readers>"] },
			],
		]);
		// the new copy is the one remembered
		const row = (
			await t.bot.query<{ pinbottom: unknown }>(
				"select pinbottom from guilds where id = ?",
				[guild.id],
			)
		)[0]!;
		const posted = t.discord.botMessagesIn(general).at(-1)!;
		const options = dbJson<Record<string, { lastCopy?: string }>>(
			row.pinbottom,
		);
		expect(options[general.id]!.lastCopy).toBe(posted.id);
	});

	it("messages from bots and webhooks don't move it", async () => {
		const s = await setup(...keep("other", "rules"));
		const other = s.channel("other");
		// past the 5 s window (0.25 s at this timerScale): a message that moved it would post a
		// copy at once
		await sleep(350);
		const start = t.discord.mark();
		t.discord.webhookSends(other, "hook", "from a webhook");
		await t.discord.barrier(other);
		expect(botActivity(start, other)).toEqual([]);
	}, 30_000);

	it("doesn't work in DMs", async () => {
		const s = await setup();
		const owner = s.user("owner");
		const dm = t.discord.dmChannelFor(owner);
		const start = t.discord.mark();
		t.discord.userSends(
			dm,
			owner,
			`ip!pinbottom <#${s.channel("other").id}> hi`,
		);
		const reply = await t.discord.waitForBotMessage(dm, { after: start });
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(
			`"<:error:0> You can only use \`ip!pinbottom\` in a server, not in DMs."`,
		);
	}, 30_000);

	it("the old ip!pinbottom #channel text opens the panel and says it saved nothing", async () => {
		const s = await setup({
			as: "owner",
			in: "general",
			send: "ip!pinbottom #other rules",
		});
		expect(seen(s, "owner")).toMatchInlineSnapshot(`
			"owner:
			  ip!pinbottom #other rules
			inter·punct:
			  :warning: What you typed after \`pinbottom\` wasn't saved. Messages pinned at the bottom are set here now.
			inter·punct:
			  ## 📌 Pinned at the bottom
			  -# A message inter·punct posts again after each new message in its channel, so it's always the last one. Each card says how long inter·punct waits between posts, and **Edit** changes the wait.
			  No messages kept at the bottom yet.
			  [‹ All settings]
			  [📌 Keep a message at the bottom]"
		`);
		const other = s.channel("other");
		expect(t.discord.botMessagesIn(other)).toEqual([]);
		expect(await chat(s, other)).toEqual([]);
	}, 30_000);

	it("nested mentions can't slip past the strip and ping", async () => {
		const s = await setup();
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		const role = s.guild.addRole("staff");
		const other = s.channel("other");
		const start = t.discord.mark();
		await play(
			s,
			...keep(
				"other",
				`@@everyoneeveryone <<@1>@&${role.id}> rules`,
				"mod",
			),
		);
		const posts = t.discord.callsSince(
			start,
			(c) =>
				c.route === ROUTES.postMessage && c.params.channel === other.id,
		);
		expect(
			posts.map((c) => [c.body.content, c.body.allowed_mentions]),
		).toEqual([["rules", { parse: [], users: [], roles: [] }]]);
	}, 30_000);

	it("needs Manage Server", async () => {
		const s = await setup(
			{ as: "member", in: "general", slash: "pinbottom" },
			{ expect: { last: { contains: "Manage Server" } } },
		);
		expect(seen(s, "member")).toMatchInlineSnapshot(`
			"inter·punct (only member, member used /pinbottom):
			  :error: You need the **Manage Server** permission to use /pinbottom."
		`);
	}, 30_000);

	it("needs Manage Server (text command)", async () => {
		const s = await setup(
			{ as: "member", in: "general", send: "ip!pinbottom #other hi" },
			{ expect: { last: { contains: "Manage Server" } } },
		);
		expect(seen(s, "member")).toMatchInlineSnapshot(`
			"member:
			  ip!pinbottom #other hi
			inter·punct:
			  :error: You need the **Manage Server** permission to use \`ip!pinbottom\`."
		`);
	}, 30_000);
});
