// Battleship, played to the end by two players. The game is a public message; each player
// places ships and fires from their own board, a message only they see. Nothing public,
// and nothing on the other player's board, shows where the ships are.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";
import { forfeitGame } from "../harness/conversation";
import { buttonsOf, idNamed, textOf } from "../harness/layout";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";

const EPHEMERAL = 1 << 6;
/** the rules, in the part at the bottom of the lobby and the game */
const RULES =
	"- Each player places five ships on their own board, which only they see, then presses Ready.\n- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!\n- Hit every square of a ship to sink it. Sink all five ships to win.";
const SHIP_COLORS = /[🟫🟩🟪]/u;
/** the lobby (shared/lobby.ts) alice opens */
const LOBBY =
	"### Battleship\n<@<user:alice>> wants to play. Anyone can join.\n-# Closes <t:…:R> if nobody joins.\n" +
	RULES;

describe("battleship", () => {
	const t = useBot();
	// times move with the clock: shown as <t:…:R>
	beforeEach(() => {
		t.discord.redactTimes = true;
	});

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		const carol = t.discord.createUser("carol");
		for (const u of [alice, bob, carol]) guild.addMember(u);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob, carol };
	}

	async function press(msg: FakeMessage, user: FakeUser, name: string) {
		return await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, user, idNamed(msg, name)),
		);
	}

	/** `user` presses Give Up on the game's message, then Give up on its confirmation. */
	const giveUp = (game: FakeMessage, user: FakeUser) =>
		forfeitGame(t.discord, game, user, idNamed(game, "give_up"));

	async function start(channel: FakeChannel, by: FakeUser) {
		const mark = t.discord.mark();
		t.discord.userSends(channel, by, "ip!battleship");
		await t.discord.waitForBotMessage(channel, { after: mark });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	/** Opens `user`'s board: a reply only they see, kept as a message to press on. */
	async function openBoard(game: FakeMessage, user: FakeUser) {
		const ix = t.discord.clickButton(game, user, idNamed(game, "board"));
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.type).toBe(4);
		expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		return t.discord.replyMessage(ix);
	}

	/**
	 * `press`, for a move the other player's open board shows: it is edited in the
	 * background, so the next press on it waits for that edit.
	 */
	async function pressWatched(
		msg: FakeMessage,
		user: FakeUser,
		name: string,
	) {
		const mark = t.discord.mark();
		const r = await press(msg, user, name);
		await t.discord.waitForCall(
			(c) => c.route === "PATCH /webhooks/:app/:token/messages/@original",
			{ after: mark },
		);
		return r;
	}

	/**
	 * Ship n from (0, n - 1) to the right: the fleet in the top left corner. `watched`: the
	 * other player has their board open, so Ready edits it.
	 */
	async function placeFleet(
		board: FakeMessage,
		user: FakeUser,
		{ ready = true, watched = false } = {},
	) {
		for (const ship of [1, 2, 3, 4, 5]) {
			await press(board, user, "num,x,0");
			await press(board, user, `num,y,${ship - 1}`);
			await press(board, user, "ships");
			await press(board, user, `ship,${ship}`);
			const r = await press(board, user, "put,1,0");
			expect(r.type).toBe(7);
		}
		if (!ready) return;
		const r = await (watched ? pressWatched : press)(board, user, "ready");
		expect(r.type).toBe(7);
		return r;
	}

	/** Fires at (x, y); `watched`: the shot edits the other player's open board. */
	async function fireAt(
		board: FakeMessage,
		user: FakeUser,
		x: number,
		y: number,
		{ watched = true } = {},
	) {
		await press(board, user, `num,x,${x}`);
		await press(board, user, `num,y,${y}`);
		return await (watched ? pressWatched : press)(board, user, "fire");
	}

	it("a full game: join, place the fleets, fire until one is sunk", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		expect(t.discord.redact(textOf(game))).toBe(LOBBY);
		expect(buttonsOf(game).map((b) => b.label)).toEqual(["Join", "Cancel"]);
		const own = await press(game, s.alice, "join");
		expect(textOf(own.data)).toMatch(/Battleship is for two players\./);
		await press(game, s.bob, "join");
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			Both players place their ships.
			<@<user:alice>> is placing ships.
			<@<user:bob>> is placing ships.
			-# <@<user:alice>> vs <@<user:bob>>
			-# Press Your board to place your ships. Only you see your board.
			-# Last move <t:…:R>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);

		const outsider = await press(game, s.carol, "board");
		expect(t.discord.redact(textOf(outsider.data))).toBe(
			"<:error:0> Only <@<user:alice>> and <@<user:bob>> can play this game. To start a game of your own, use </play:<id>>.",
		);

		const aliceBoard = await openBoard(game, s.alice);
		expect(t.discord.redact(textOf(aliceBoard))).toMatchInlineSnapshot(`
			"**Your board**
			Pick a letter and a number, then press Place ship.
			Still to place: Carrier, Battleship, Cruiser, Submarine, Destroyer.
			🟦🇦​🇧​🇨​🇩​🇪​🇫​🇬​🇭​🇮​🇯​
			1️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			2️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			3️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			4️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			5️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			6️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			7️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			8️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			9️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦
			0️⃣🟦🟦🟦🟦🟦🟦🟦🟦🟦🟦"
		`);
		// someone else pressing alice's board
		const forged = await press(aliceBoard, s.bob, "num,x,0");
		expect(textOf(forged.data)).toMatch(/This isn't your board\.$/);

		await placeFleet(aliceBoard, s.alice);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			Both players place their ships.
			<@<user:alice>> is ready.
			<@<user:bob>> is placing ships.
			-# <@<user:alice>> vs <@<user:bob>>
			-# Press Your board to place your ships. Only you see your board.
			-# Last move <t:…:R>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);
		expect(textOf(game)).not.toMatch(SHIP_COLORS);

		const bobBoard = await openBoard(game, s.bob);
		// bob's board doesn't show alice's ships anywhere
		await press(bobBoard, s.bob, "view");
		expect(textOf(bobBoard)).not.toMatch(SHIP_COLORS);
		await press(bobBoard, s.bob, "view");
		await placeFleet(bobBoard, s.bob, { watched: true });
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			It's <@<user:alice>>'s turn.
			Both players are ready.
			Ships left: <@<user:alice>> 5, <@<user:bob>> 5
			-# <@<user:alice>> vs <@<user:bob>>
			-# Press Your board to fire. Only you see your board.
			-# Last move <t:…:R>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);

		// alice's board, open since before bob was ready, shows it is her turn
		expect(t.discord.redact(textOf(aliceBoard)).split("\n")[1]).toBe(
			"It's your turn. Go to their board to fire.",
		);
		await press(aliceBoard, s.alice, "view");
		expect(t.discord.redact(textOf(aliceBoard)).split("\n")[0]).toBe(
			"**Their board**",
		);
		expect(textOf(aliceBoard)).not.toMatch(SHIP_COLORS);

		// bob can't fire out of turn
		await press(bobBoard, s.bob, "view");
		const early = await fireAt(bobBoard, s.bob, 9, 9, { watched: false });
		expect(t.discord.redact(textOf(early.data))).toBe(
			"<:error:0> It's <@<user:alice>>'s turn. Wait for them to move.",
		);

		// alice hits every square of bob's fleet (17); bob misses in the bottom rows
		const fleet: [number, number][] = [];
		for (const [y, length] of [5, 4, 3, 3, 2].entries())
			for (let x = 0; x < length; x++) fleet.push([x, y]);
		const misses: [number, number][] = [];
		for (let y = 5; y < 10; y++)
			for (let x = 0; x < 10; x++) misses.push([x, y]);
		const results: string[] = [];
		for (const [i, [x, y]] of fleet.entries()) {
			const r = await fireAt(aliceBoard, s.alice, x, y);
			expect(r.type).toBe(7);
			results.push(t.discord.redact(textOf(game)).split("\n")[2]!);
			if (i === fleet.length - 1) break;
			await press(bobBoard, s.bob, "refresh");
			const [mx, my] = misses[i]!;
			expect((await fireAt(bobBoard, s.bob, mx, my)).type).toBe(7);
			await press(aliceBoard, s.alice, "refresh");
		}
		expect(results.filter((r) => /sank/.test(r))).toMatchInlineSnapshot(`
			[
			  "<@<user:alice>> fired at E1 and sank the Carrier!",
			  "<@<user:alice>> fired at D2 and sank the Battleship!",
			  "<@<user:alice>> fired at C3 and sank the Cruiser!",
			  "<@<user:alice>> fired at C4 and sank the Submarine!",
			  "<@<user:alice>> fired at B5 and sank the Destroyer, the last ship!",
			]
		`);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			🏆 <@<user:alice>> won: sank every ship.
			<@<user:alice>> fired at B5 and sank the Destroyer, the last ship!
			Ships left: <@<user:alice>> 5, <@<user:bob>> 0
			-# <@<user:alice>> vs <@<user:bob>>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);
		// a finished game offers a rematch
		expect(buttonsOf(game).map((b) => b.label)).toEqual([
			"Your board",
			"Rematch",
		]);
		expect(t.discord.redact(textOf(aliceBoard)).split("\n")[1]).toBe(
			"🏆 You won: sank every ship.",
		);
		await press(bobBoard, s.bob, "refresh");
		expect(t.discord.redact(textOf(bobBoard)).split("\n")[1]).toBe(
			"🏆 <@<user:alice>> won: sank every ship.",
		);
		// the board shows bob's own fleet, hit squares crossed out
		await press(bobBoard, s.bob, "view");
		expect(textOf(bobBoard)).toMatch(/❎/);
	});

	it("giving up before both are ready: no ships to count", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		const { offer, answer } = await giveUp(game, s.bob);
		expect(textOf(offer.data)).toBe(
			"**Give up this game?** The other player wins.",
		);
		expect(offer.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		expect(answer.type).toBe(7);
		expect(t.discord.redact(textOf(game)).split("\n")[1]).toBe(
			"🏆 <@<user:alice>> won: <@<user:bob>> gave up.",
		);
		expect(textOf(game)).not.toMatch(/Ships left/);
		// a board on a finished game has no aim buttons, which would do nothing
		const board = await openBoard(game, s.alice);
		expect(buttonsOf(board).map((b) => b.label)).toEqual([
			"Go to their board",
			"↻ Refresh",
		]);
	});

	it("after a failed edit of the game's message, a press redraws it", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		const aliceBoard = await openBoard(game, s.alice);
		// alice places a ship while editing the game's message fails (gone for a moment,
		// as a 5xx Discord gives up on would leave it)
		game.deleted = true;
		await press(aliceBoard, s.alice, "num,x,0");
		await press(aliceBoard, s.alice, "num,y,0");
		await press(aliceBoard, s.alice, "ships");
		await press(aliceBoard, s.alice, "ship,5");
		expect((await press(aliceBoard, s.alice, "put,1,0")).type).toBe(7);
		game.deleted = false;
		// the message's buttons are a stage behind: the first press brings it up to date
		const r = await press(game, s.bob, "give_up");
		expect(r.type).toBe(7);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			Both players place their ships.
			<@<user:alice>> is placing ships.
			<@<user:bob>> is placing ships.
			-# <@<user:alice>> vs <@<user:bob>>
			-# Press Your board to place your ships. Only you see your board.
			-# Last move <t:…:R>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);
		// and its buttons work again
		const board = await press(game, s.bob, "board");
		expect(board.type).toBe(4);
		await giveUp(game, s.bob);
		expect(t.discord.redact(textOf(game)).split("\n")[1]).toBe(
			"🏆 <@<user:alice>> won: <@<user:bob>> gave up.",
		);
	});

	it("both players press Ready at once", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		const aliceBoard = await openBoard(game, s.alice);
		const bobBoard = await openBoard(game, s.bob);
		await placeFleet(aliceBoard, s.alice, { ready: false });
		await placeFleet(bobBoard, s.bob, { ready: false });
		const answers = await Promise.all([
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					aliceBoard,
					s.alice,
					idNamed(aliceBoard, "ready"),
				),
			),
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					bobBoard,
					s.bob,
					idNamed(bobBoard, "ready"),
				),
			),
		]);
		// both are stored: a press whose game changed under it makes its move again on
		// what the other stored (the race itself, made to happen every time, is in
		// tests/unit/bot/features/games/battleship-race.test.ts)
		expect(answers.map((r) => r.type)).toEqual([7, 7]);
		expect(t.discord.redact(textOf(game)).split("\n")[2]).toBe(
			"Both players are ready.",
		);
	});

	it("presses that keep losing the race for the game: try again", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		// each player has six boards open, each about to place a ship on its own row
		const boards: [FakeMessage, FakeUser][] = [];
		for (let i = 0; i < 6; i++)
			for (const user of [s.alice, s.bob]) {
				const board = await openBoard(game, user);
				for (const name of [
					"num,x,0",
					`num,y,${i}`,
					"ships",
					`ship,${(i % 5) + 1}`,
				])
					await press(board, user, name);
				boards.push([board, user]);
			}
		// every Place Ship arrives at once, and each changes the game: a press whose game
		// changed under it makes its move again on what was stored, up to three times
		const answers = await Promise.all(
			boards.map(([board, user]) =>
				t.discord.waitForInteractionResponse(
					t.discord.clickButton(
						board,
						user,
						idNamed(board, "put,1,0"),
					),
				),
			),
		);
		const placed = answers.filter((r) => r.type === 7);
		const lost = answers.filter((r) => r.type !== 7);
		expect(lost.length).toBeGreaterThan(0);
		for (const r of placed)
			expect(textOf(r.data).split("\n")[0]).toBe("**Your board**");
		for (const r of lost) {
			expect(r.data.flags).toBe(EPHEMERAL);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> The game changed while you pressed. Try again."`,
			);
		}
		// every press that placed its ship stored it; the others changed nothing
		const [row] = await t.bot.query<{ stage: number | string }>(
			"select stage from elements where kind = 'BSG' order by id desc limit 1",
		);
		expect(Number(row!.stage)).toBe(1 + placed.length);
	});

	/** Starts a game of alice's that bob joins: its public message. */
	async function started(s: ReturnType<typeof setup>) {
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		return game;
	}

	/** The line under a board's title: what the board says to its player. */
	const statusOf = (board: FakeMessage) =>
		t.discord.redact(textOf(board)).split("\n")[1];

	it("a give-up shows on both open boards, and a shot aimed before is not fired", async () => {
		const s = setup();
		const game = await started(s);
		const aliceBoard = await openBoard(game, s.alice);
		const bobBoard = await openBoard(game, s.bob);
		await placeFleet(aliceBoard, s.alice, { watched: true });
		await placeFleet(bobBoard, s.bob, { watched: true });
		// alice aims at bob's board on her turn
		await press(aliceBoard, s.alice, "view");
		await press(aliceBoard, s.alice, "num,x,9");
		await press(aliceBoard, s.alice, "num,y,9");
		// her client still shows the board as it was when bob gives up
		const aimed = t.discord.olderRender(aliceBoard);
		const mark = t.discord.mark();
		await giveUp(game, s.bob);
		// both boards are open: the give-up shows on them without a press
		await t.discord.waitForCall(
			(c) => c.route === "PATCH /webhooks/:app/:token/messages/@original",
			{ after: mark },
		);
		await vi.waitFor(() =>
			expect(statusOf(aliceBoard)).toBe(
				"🏆 You won: <@<user:bob>> gave up.",
			),
		);
		// Fire on the board as it was shows the board as it is, and fires nothing
		const fire = await press(aimed, s.alice, "fire");
		expect(fire.type).toBe(7);
		expect(t.discord.redact(textOf(fire.data)).split("\n")[1]).toBe(
			"🏆 You won: <@<user:bob>> gave up.",
		);
		expect(textOf(game)).not.toContain("fired at");
		await press(bobBoard, s.bob, "refresh");
		expect(statusOf(bobBoard)).toBe("🏆 <@<user:alice>> won: you gave up.");
	});

	it("a second board of the same player shows the game as it was: its presses are checked on the game", async () => {
		const s = setup();
		const game = await started(s);
		const aliceBoard = await openBoard(game, s.alice);
		// alice opens her board again, and picks a ship to place at A1 on it
		const second = await openBoard(game, s.alice);
		for (const name of ["num,x,0", "num,y,0", "ships", "ship,2"])
			await press(second, s.alice, name);
		// meanwhile, on her first board, she places her fleet from A1
		await placeFleet(aliceBoard, s.alice, { ready: false });
		const overlap = await press(second, s.alice, "put,1,0");
		expect(t.discord.redact(textOf(overlap.data))).toBe(
			"<:error:0> That ship doesn't fit there.",
		);
		await press(aliceBoard, s.alice, "ready");
		const afterReady = await press(second, s.alice, "put,1,0");
		expect(t.discord.redact(textOf(afterReady.data))).toBe(
			"<:error:0> You can't move your ships now.",
		);

		const bobBoard = await openBoard(game, s.bob);
		await placeFleet(bobBoard, s.bob, { watched: true });
		// both of alice's boards go to bob's board on her turn
		await press(second, s.alice, "back");
		for (const board of [aliceBoard, second]) {
			await press(board, s.alice, "refresh");
			await press(board, s.alice, "view");
		}
		expect((await fireAt(aliceBoard, s.alice, 9, 9)).type).toBe(7);
		await press(bobBoard, s.bob, "refresh");
		await press(bobBoard, s.bob, "view");
		expect((await fireAt(bobBoard, s.bob, 9, 9)).type).toBe(7);
		// a shot is checked on the game, whatever the board shows
		const again = await fireAt(second, s.alice, 9, 9, { watched: false });
		expect(t.discord.redact(textOf(again.data))).toBe(
			"<:error:0> You already fired there.",
		);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"### Battleship
			It's <@<user:alice>>'s turn.
			<@<user:bob>> fired at J10 and missed.
			Ships left: <@<user:alice>> 5, <@<user:bob>> 5
			-# <@<user:alice>> vs <@<user:bob>>
			-# Press Your board to fire. Only you see your board.
			-# Last move <t:…:R>
			- Each player places five ships on their own board, which only they see, then presses Ready.
			- Then take turns firing at the other player's board. Pick a letter and a number, then press Fire!
			- Hit every square of a ship to sink it. Sink all five ships to win."
		`);
	});

	it("a board whose game was deleted after 90 days unused says so", async () => {
		const s = setup();
		const game = await started(s);
		const board = await openBoard(game, s.alice);
		// alice keeps pressing her board, which doesn't touch the game: after 90 days
		// without a press on the game, the next start deletes it
		const [row] = await t.bot.query<{ id: number | string }>(
			"select id from elements where kind = 'BSG' order by id desc limit 1",
		);
		const id = Number(row!.id);
		await t.bot.query("update elements set last_used = ? where id = ?", [
			Date.now() - 91 * 24 * 60 * 60 * 1000,
			id,
		]);
		await t.bot.restart();
		await vi.waitFor(
			async () => {
				const left = await t.bot.query(
					"select id from elements where id = ?",
					[id],
				);
				expect(left).toEqual([]);
			},
			{ timeout: 10_000 },
		);
		const r = await press(board, s.alice, "refresh");
		expect(t.discord.redact(textOf(r.data))).toBe(
			"<:error:0> This game no longer exists.",
		);
	});

	it("/play battleship answers with the game", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "battleship" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(answer.data.flags & EPHEMERAL).toBe(0);
		expect(t.discord.redact(textOf(answer.data))).toBe(LOBBY);
	});
});
