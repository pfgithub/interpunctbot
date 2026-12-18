// The random word game (games/random-word): the picture of the word, the first to type it
// wins a trophy, the bot wins when nobody does, and a custom word only from /play.

import { describe, expect, it } from "vitest";
import { textOf } from "../harness/layout";
import { useBot } from "../harness/bot";
import { ROUTES } from "../../sim/fake-discord/route-names";
import type { FakeChannel, FakeUser } from "../../sim/fake-discord";

describe("random word", () => {
	// bot timers 5× faster: the 10 s window is 2 s
	const t = useBot({ timerScale: 5 });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** Run a command; the redacted contents of everything the bot posted in the channel. */
	async function run(channel: FakeChannel, user: FakeUser, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		// handled: everything the command posts is sent
		await t.discord.barrier(channel);
		return t.discord
			.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === channel.id,
			)
			.map((c) => t.discord.redact(c.body.content ?? ""));
	}

	/** The word is only visible in the dummyimage.com URL the bot downloads. */
	async function startRandomWord(s: ReturnType<typeof setup>) {
		t.discord.external.set("dummyimage.com/*", {
			status: 200,
			contentType: "image/png",
			body: "PNG",
		});
		const before = t.discord.externalCalls.length;
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!randomword");
		const call = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		// the collector is listening once the bot starts "typing"
		await t.discord.waitForCall(
			(c) => c.route === "POST /channels/:channel/typing",
			{ after: start },
		);
		const img = t.discord.externalCalls
			.slice(before)
			.find((c) => c.url.includes("dummyimage.com"))!;
		const word = decodeURIComponent(img.url.split("&text=")[1]!);
		return { call, word, start };
	}

	it("posts an image of the word; the first to type it wins", async () => {
		const s = setup();
		const { call, word } = await startRandomWord(s);
		expect(textOf(call.body).replace(/<t:\d+:R>/, "<t:…:R>"))
			.toMatchInlineSnapshot(`
			"### Random Word
			Quick, type the word in the picture! The first to type it gets a trophy.
			Time's up <t:…:R>."
		`);
		expect(call.body._files.map((f: any) => f.filename)).toEqual([
			"type.png",
		]);

		const mark = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "not it");
		const guess = t.discord.userSends(
			s.general,
			s.owner,
			word.toUpperCase(),
		);
		const congrats = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		expect(
			t.discord
				.redact(congrats.body.content)
				.replace(word, "<word>")
				.replace(/in [\d.]+ seconds/, "in N seconds"),
		).toMatchInlineSnapshot(
			`"🏆 <@<user:owner>> typed **<word>** first, in N seconds, and gets a trophy."`,
		);
		// a reply to the picture
		expect(congrats.body.message_reference?.message_id).toBeDefined();
		await t.discord.waitForCall(
			(c) =>
				c.route.endsWith("/reactions/:emoji/@me") &&
				c.params.message === guess.id,
			{ after: mark },
		);
		expect(guess.reactions.map((r) => r.emoji)).toEqual(["🏆"]);
	});

	it("nobody types it within 10 (bot) seconds: the bot wins", async () => {
		const s = setup();
		const { word, start } = await startRandomWord(s);
		await t.discord.waitForBotMessage(s.general, {
			after: start + 1,
			match: /Nobody typed it in time/,
			timeout: 5_000,
		});
		const posted = t.discord
			.callsSince(start, (c) => c.route === ROUTES.postMessage)
			.map((c) => c.body.content);
		// the picture, then the word and the bot's win in one message
		expect(posted).toHaveLength(2);
		expect(posted[1]).toMatch(
			new RegExp(
				`^Time's up: the word was \\*\\*${word}\\*\\*\\. Nobody typed it in time, so inter·punct gets the trophy\\.\\n-# inter·punct's trophies since it restarted: 🏆+$`,
			),
		);
	});

	it("five trophies buy a word of your own from /play", async () => {
		const s = setup();
		const said: string[] = [];
		for (let i = 0; i < 5; i++) {
			const { word } = await startRandomWord(s);
			const mark = t.discord.mark();
			t.discord.userSends(s.general, s.member, word);
			const congrats = await t.discord.waitForBotMessage(s.general, {
				after: mark,
			});
			said.push(
				t.discord
					.redact(congrats.body.content)
					.replace(word, "<word>")
					.replace(/in [\d.]+ seconds/, "in N seconds"),
			);
		}
		// from the second, the answer counts the member's trophies
		expect(said.slice(-2)).toMatchInlineSnapshot(`
			[
			  "🏆 <@<user:member>> typed **<word>** first, in N seconds, and gets a trophy.
			-# Their trophies since inter·punct restarted: 🏆🏆🏆🏆",
			  "🏆 <@<user:member>> typed **<word>** first, in N seconds, and gets a trophy.
			-# Their trophies since inter·punct restarted: 🏆🏆🏆🏆🏆",
			]
		`);

		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.member, "play", [
			{ type: 3, name: "game", value: "randomword" },
			{ type: 3, name: "word", value: "banana" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(textOf(answer.data)).toBe(
			"Your word is on its way. It costs 5 trophies.",
		);
		const post = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		expect(
			t.discord.redact(textOf(post.body)).replace(/<t:\d+:R>/, "<t:…:R>"),
		).toMatchInlineSnapshot(`
			"### Random Word
			Quick, type the word in the picture! The first to type it gets a trophy.
			Time's up <t:…:R>.
			-# <@<user:member>> picked this word for 5 trophies."
		`);
		await t.discord.waitForCall(
			(c) => c.route === "POST /channels/:channel/typing",
			{ after: mark },
		);
		expect(t.discord.externalCalls.at(-1)!.url).toContain("&text=banana");
		// the word goes to whoever types it first, as any word does
		const guessed = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "banana");
		const congrats = await t.discord.waitForBotMessage(s.general, {
			after: guessed,
		});
		expect(t.discord.redact(congrats.body.content)).toMatch(
			/^🏆 <@<user:owner>> typed \*\*banana\*\* first/,
		);
	});

	it("a custom word only works from the slash command", async () => {
		const s = setup();
		expect(await run(s.general, s.member, "ip!randomword banana"))
			.toMatchInlineSnapshot(`
				[
				  "<@<user:member>>, <:error:0> There's more after the last option than the command takes.
				Usage: \`ip!randomword\`
				For example: \`ip!randomword\`
				[Help: randomword](<https://interpunct.info/help/fun/randomword>)",
				]
			`);
	});
});
