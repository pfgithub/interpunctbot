// Battleship, played to the end by two players. The game is a public message; each player
// places ships and fires from their own board, a message only they see. Nothing public,
// and nothing on the other player's board, shows where the ships are.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { rowsOf, textOf } from "../harness/layout";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const EPHEMERAL = 1 << 6;
type Button = { custom_id?: string; label?: string; disabled?: boolean };
const SHIP_COLORS = /[🟫🟩🟪]/u;
/** the lobby (shared/lobby.ts) alice opens */
const LOBBY =
	"### Battleship\n<@<user:alice>> wants to play. Anyone can join.\n-# Sink the other player's ships before they sink yours.";

describe("battleship", () => {
	const t = useBot();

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

	const buttons = (msg: FakeMessage): Button[] =>
		rowsOf(msg).flatMap((r) => r.components);
	function named(msg: FakeMessage, name: string): string {
		const b = buttons(msg).find((x) => x.custom_id?.endsWith("|" + name));
		if (!b)
			throw new Error(
				`no ${name} in ${buttons(msg)
					.map((x) => x.custom_id)
					.join(" ")}`,
			);
		return b.custom_id!;
	}
	async function press(msg: FakeMessage, user: FakeUser, name: string) {
		return await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, user, named(msg, name)),
		);
	}

	async function start(channel: FakeChannel, by: FakeUser) {
		const mark = t.discord.mark();
		t.discord.userSends(channel, by, "ip!battleship");
		await t.discord.waitForBotMessage(channel, { after: mark });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	/** Opens `user`'s board: a reply only they see, kept as a message to press on. */
	async function openBoard(
		channel: FakeChannel,
		game: FakeMessage,
		user: FakeUser,
	) {
		const r = await press(game, user, "board");
		expect(r.type).toBe(4);
		expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		const board = t.discord.existingMessage(channel, t.discord.botUser, "");
		board.content = r.data.content ?? "";
		board.components = r.data.components;
		board.flags = r.data.flags & ~EPHEMERAL;
		return board;
	}

	/** Ship n from (0, n - 1) to the right: the fleet in the top left corner. */
	async function placeFleet(
		board: FakeMessage,
		user: FakeUser,
		{ ready = true } = {},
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
		const r = await press(board, user, "ready");
		expect(r.type).toBe(7);
		return r;
	}

	async function fireAt(
		board: FakeMessage,
		user: FakeUser,
		x: number,
		y: number,
	) {
		await press(board, user, `num,x,${x}`);
		await press(board, user, `num,y,${y}`);
		return await press(board, user, "fire");
	}

	it("a full game: join, place the fleets, fire until one is sunk", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		expect(t.discord.redact(textOf(game))).toBe(LOBBY);
		expect(buttons(game).map((b) => b.label)).toEqual([
			"Join",
			"Cancel",
			"Rules",
		]);
		const own = await press(game, s.alice, "join");
		expect(textOf(own.data)).toMatch(/battleship is for two/);
		await press(game, s.bob, "join");
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"**Battleship**
			<@<user:alice>> vs <@<user:bob>>
			<@<user:alice>>: placing ships
			<@<user:bob>>: placing ships
			Press Your board to place your ships. Only you see your board."
		`);

		const outsider = await press(game, s.carol, "board");
		expect(textOf(outsider.data)).toMatch(/You're not in this game\.$/);

		const aliceBoard = await openBoard(s.general, game, s.alice);
		expect(t.discord.redact(textOf(aliceBoard))).toMatchInlineSnapshot(`
			"**Your board**
			Place your ships: pick a letter and a number, then Place Ship. Left: Carrier, Battleship, Cruiser, Submarine, Destroyer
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
			"**Battleship**
			<@<user:alice>> vs <@<user:bob>>
			<@<user:alice>>: ready
			<@<user:bob>>: placing ships
			Press Your board to place your ships. Only you see your board."
		`);
		expect(textOf(game)).not.toMatch(SHIP_COLORS);

		const bobBoard = await openBoard(s.general, game, s.bob);
		// bob's board doesn't show alice's ships anywhere
		await press(bobBoard, s.bob, "view");
		expect(textOf(bobBoard)).not.toMatch(SHIP_COLORS);
		await press(bobBoard, s.bob, "view");
		await placeFleet(bobBoard, s.bob);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"**Battleship**
			<@<user:alice>> vs <@<user:bob>>
			Both players are ready.
			Ships left: <@<user:alice>> 5, <@<user:bob>> 5
			It's <@<user:alice>>'s turn: press Your board to fire."
		`);

		// alice's board is from before bob was ready: ↻ brings it up to date
		await press(aliceBoard, s.alice, "refresh");
		await press(aliceBoard, s.alice, "view");
		expect(t.discord.redact(textOf(aliceBoard)).split("\n")[0]).toBe(
			"**Their board**",
		);
		expect(textOf(aliceBoard)).not.toMatch(SHIP_COLORS);

		// bob can't fire out of turn
		await press(bobBoard, s.bob, "view");
		const early = await fireAt(bobBoard, s.bob, 9, 9);
		expect(textOf(early.data)).toMatch(/It's not your turn\.$/);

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
			  "<@<user:alice>> fired at E1: hit and sank the Carrier!",
			  "<@<user:alice>> fired at D2: hit and sank the Battleship!",
			  "<@<user:alice>> fired at C3: hit and sank the Cruiser!",
			  "<@<user:alice>> fired at C4: hit and sank the Submarine!",
			  "<@<user:alice>> fired at B5: hit and sank the Destroyer, the last ship!",
			]
		`);
		expect(t.discord.redact(textOf(game))).toMatchInlineSnapshot(`
			"**Battleship**
			<@<user:alice>> won! (Sank every ship). Players: <@<user:alice>>, <@<user:bob>>
			<@<user:alice>> fired at B5: hit and sank the Destroyer, the last ship!"
		`);
		// a finished game offers a rematch
		expect(buttons(game).map((b) => b.label)).toEqual([
			"Your board",
			"Rules",
			"Rematch",
		]);
		expect(t.discord.redact(textOf(aliceBoard)).split("\n")[1]).toBe(
			"You won! (Sank every ship)",
		);
		await press(bobBoard, s.bob, "refresh");
		expect(t.discord.redact(textOf(bobBoard)).split("\n")[1]).toBe(
			"<@<user:alice>> won! (Sank every ship)",
		);
		// the board shows bob's own fleet, hit squares crossed out
		await press(bobBoard, s.bob, "view");
		expect(textOf(bobBoard)).toMatch(/❎/);
	});

	it("giving up, and the rules", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		const rules = await press(game, s.carol, "rules");
		expect(rules.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		expect(textOf(rules.data)).toMatchInlineSnapshot(`
			"Each player places five ships on their own board, which only they see, then presses Ready.
			Then you take turns firing at the other player's board: pick a letter and a number, then press Fire!
			Hit every square of a ship to sink it. Sink all five ships to win."
		`);
		await press(game, s.bob, "join");
		const r = await press(game, s.bob, "give_up");
		expect(r.type).toBe(7);
		expect(t.discord.redact(textOf(game)).split("\n")[1]).toBe(
			"<@<user:alice>> won! (Other player gave up). Players: <@<user:alice>>, <@<user:bob>>",
		);
	});

	it("after a failed edit of the game's message, a press redraws it", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		const aliceBoard = await openBoard(s.general, game, s.alice);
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
			"**Battleship**
			<@<user:alice>> vs <@<user:bob>>
			<@<user:alice>>: placing ships
			<@<user:bob>>: placing ships
			Press Your board to place your ships. Only you see your board."
		`);
		// and its buttons work again
		const board = await press(game, s.bob, "board");
		expect(board.type).toBe(4);
		const gaveUp = await press(game, s.bob, "give_up");
		expect(gaveUp.type).toBe(7);
		expect(t.discord.redact(textOf(game)).split("\n")[1]).toBe(
			"<@<user:alice>> won! (Other player gave up). Players: <@<user:alice>>, <@<user:bob>>",
		);
	});

	it("both players press Ready at once", async () => {
		const s = setup();
		const game = await start(s.general, s.alice);
		await press(game, s.bob, "join");
		const aliceBoard = await openBoard(s.general, game, s.alice);
		const bobBoard = await openBoard(s.general, game, s.bob);
		await placeFleet(aliceBoard, s.alice, { ready: false });
		await placeFleet(bobBoard, s.bob, { ready: false });
		const answers = await Promise.all([
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					aliceBoard,
					s.alice,
					named(aliceBoard, "ready"),
				),
			),
			t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					bobBoard,
					s.bob,
					named(bobBoard, "ready"),
				),
			),
		]);
		// (one process takes them one at a time: the race itself is in
		// tests/unit/games/battleship-race.test.ts)
		expect(answers.map((r) => r.type)).toEqual([7, 7]);
		expect(t.discord.redact(textOf(game)).split("\n")[2]).toBe(
			"Both players are ready.",
		);
	});

	it("/play battleship posts the game in the channel", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "battleship" },
		]);
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(textOf(answer.data)).toBe("✓");
		const post = await t.discord.waitForBotMessage(s.general, {
			after: mark,
		});
		expect(t.discord.redact(textOf(post.body))).toBe(LOBBY);
	});
});
