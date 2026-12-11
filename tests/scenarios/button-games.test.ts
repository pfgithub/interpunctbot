// Button games other than tic tac toe (which lives in buttons-panels.test.ts) and
// battleship (battleship.test.ts): connect4, checkers, ultimate / infinite tic tac toe,
// paper soccer, circle game, calculator, and battleship's old setup-only boards. All of
// them store their state in the `elements` table and redraw the message with an
// UPDATE_MESSAGE (type 7) response.

import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import { savedGame } from "../harness/games";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const EPHEMERAL = 1 << 6;

type Button = {
	type: number;
	custom_id?: string;
	label?: string;
	style?: number;
	url?: string;
	disabled?: boolean;
};
type Row = { type: 1; components: Button[] };

const buttons = (rows: Row[]) => rows.flatMap((r) => r.components);
/** custom_id of the button whose id ends with `|<name>` (`#n#GAME|<id>|<kind>|<stage>|<name>`). */
function idFor(rows: Row[], name: string): string {
	const b = buttons(rows).find((c) => c.custom_id?.endsWith("|" + name));
	if (!b)
		throw new Error(
			`no button "${name}" in: ${buttons(rows)
				.map((c) => c.custom_id ?? c.label)
				.join(", ")}`,
		);
	return b.custom_id!;
}
/** custom_id of the first button with this label. */
function byLabel(rows: Row[], label: string): string {
	const b = buttons(rows).find((c) => c.label === label);
	if (!b?.custom_id)
		throw new Error(
			`no button labelled "${label}" in: ${buttons(rows)
				.map((c) => c.label)
				.join(", ")}`,
		);
	return b.custom_id;
}
/** Labels per row, for readable snapshots. Zero-width spaces become "·". */
function layout(rows: Row[]): string[] {
	return rows.map((r) =>
		r.components
			.map(
				(c) =>
					(c.label ?? "?").replace(/​/g, "·") +
					(c.disabled ? "(off)" : ""),
			)
			.join(" | "),
	);
}

describe("button games", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		const carol = t.discord.makeUser("carol");
		guild.addMember(alice);
		guild.addMember(bob);
		guild.addMember(carol);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob, carol };
	}

	/** Send a text command and return the bot's posted message. */
	async function command(channel: FakeChannel, user: FakeUser, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(channel).at(-1)!;
		return {
			content: call.body.content as string,
			msg,
			rows: (call.body.components ?? []) as Row[],
		};
	}

	/** Click a button and wait for the bot's response. */
	async function click(msg: FakeMessage, user: FakeUser, customId: string) {
		const ix = t.discord.clickButton(msg, user, customId);
		return await t.discord.waitForInteractionResponse(ix);
	}

	/** Start a game with `alice` and have `bob` join. Returns the playing message. */
	async function startAndJoin(s: ReturnType<typeof setup>, cmd: string) {
		const g = await command(s.general, s.alice, cmd);
		const r = await click(g.msg, s.bob, idFor(g.rows, "join"));
		expect(r.type).toBe(7);
		return { msg: g.msg, joining: g, r, rows: r.data.components as Row[] };
	}

	async function lastGame(kind: string) {
		const row = (
			await t.bot.query<{
				stage: number | string;
				state: string;
			}>(
				"select stage, state from elements where kind = ? order by id desc limit 1",
				[kind],
			)
		)[0]!;
		return { stage: Number(row.stage), state: dbJson(row.state) };
	}

	// ---------------------------------------------------------------- shared joining flow

	describe("joining (shared by the gamelib games)", () => {
		it("the starting message", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> is starting a game of Connect 4"`,
			);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join Game | Cancel | Rules",
				]
			`);
		});

		it("rules are an ephemeral reply and don't advance the game", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!connect4");
			const r = await click(g.msg, s.carol, idFor(g.rows, "rules"));
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(r.data.content).toMatchInlineSnapshot(
				`"Try to get 4 in a row in any direction, including diagonal."`,
			);
			// the join button still works
			const joined = await click(g.msg, s.bob, idFor(g.rows, "join"));
			expect(joined.type).toBe(7);
		});

		it("only the starter can cancel", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!checkers");
			const denied = await click(g.msg, s.bob, idFor(g.rows, "end"));
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> Only <@<user:alice>> can cancel."`,
			);
			expect(denied.data.flags).toBe(EPHEMERAL);
			const r = await click(g.msg, s.alice, idFor(g.rows, "end"));
			expect(r.type).toBe(7);
			expect(r.data.content).toBe("Canceled game.");
			expect(r.data.components).toEqual([]);
			// the stored message is updated in place
			expect(g.msg.content).toBe("Canceled game.");
		});

		it("joining your own game offers 'play against yourself' (a copy of the game)", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!uttt");
			const r = await click(g.msg, s.alice, idFor(g.rows, "join"));
			expect(r.type).toBe(4);
			expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
			expect(r.data.content).toBe("You are already in the game.");
			expect(layout(r.data.components)).toEqual([
				"Play against yourself",
			]);
			const anyway = await click(
				g.msg,
				s.alice,
				r.data.components[0].components[0].custom_id,
			);
			expect(anyway.type).toBe(7);
			expect(t.discord.redact(anyway.data.content)).toContain(
				"<@<user:alice>>",
			);
		});
	});

	// ---------------------------------------------------------------- connect 4

	describe("connect4", () => {
		it("join → four in a column wins", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			expect(t.discord.redact(g.r.data.content)).toMatchInlineSnapshot(`
				"
				**Connect 4**
				<@<user:alice>>'s turn (<:r:<id>>)
				==============
				<:number1:<id>><:number2:<id>><:number3:<id>><:number4:<id>><:number5:<id>><:number6:<id>><:number7:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				==============
				Try to get 4 in a row in any direction, including diagonal."
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3 | 4",
				  "5 | 6 | 7",
				  "Rules | Give Up",
				]
			`);

			let rows = g.rows;
			let r: any;
			// red = alice (column 1), yellow = bob (column 2)
			for (let i = 0; i < 3; i++) {
				r = await click(g.msg, s.alice, byLabel(rows, "1"));
				rows = r.data.components;
				r = await click(g.msg, s.bob, byLabel(rows, "2"));
				rows = r.data.components;
			}
			r = await click(g.msg, s.alice, byLabel(rows, "1"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"
				**Connect 4**
				<@<user:alice>> won! (Won!)
				==============
				<:number1:<id>><:number2:<id>><:number3:<id>><:number4:<id>><:number5:<id>><:number6:<id>><:number7:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:r:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:r:<id>><:y:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:r:<id>><:y:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:r:<id>><:y:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				==============
				Try to get 4 in a row in any direction, including diagonal."
			`);
			expect(layout(r.data.components)).toEqual(["Rules"]);
			expect(
				(await savedGame(t.bot, r.data.components)).state.state.status
					.s,
			).toBe("winner");
		});

		it("moving out of turn", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const r = await click(g.msg, s.bob, byLabel(g.rows, "4"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> You can't do that."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("giving up: only the player whose turn it is", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const denied = await click(g.msg, s.bob, idFor(g.rows, "give_up"));
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> It's not your turn."`,
			);
			const r = await click(g.msg, s.alice, idFor(g.rows, "give_up"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"
				**Connect 4**
				<@<user:bob>> won! (Other player gave up)
				==============
				<:number1:<id>><:number2:<id>><:number3:<id>><:number4:<id>><:number5:<id>><:number6:<id>><:number7:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				<:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>><:w:<id>>
				==============
				Try to get 4 in a row in any direction, including diagonal."
			`);
		});

		it("clicking after the game is over", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!connect4");
			const over = await click(g.msg, s.alice, idFor(g.rows, "give_up"));
			const r = await click(
				g.msg,
				s.bob,
				idFor(over.data.components, "rules"),
			);
			// rules still work on a finished game
			expect(r.type).toBe(4);
			// a stale move button redraws the finished game
			const stale = await click(g.msg, s.bob, byLabel(g.rows, "3"));
			expect(stale.type).toBe(7);
			expect(stale.data.content).toBe(over.data.content);
		});
	});

	// ---------------------------------------------------------------- checkers

	describe("checkers", () => {
		it("join → first move → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!checkers");
			expect(t.discord.redact(g.r.data.content)).toMatchInlineSnapshot(`
				"**Checkers**
				=== <@<user:alice>>'s turn (<:rt:<id>>) ===
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:r3:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:r6:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:r9:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rC:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				=== <@<user:alice>>'s turn (<:rt:<id>>) ==="
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖(off) | ↗(off) | Rules",
				  "↙(off) | ↘(off) | Give Up",
				  "1(off) | 2(off) | 3 | 4(off)",
				  "5(off) | 6 | 7(off) | 8(off)",
				  "9 | A(off) | B(off) | C",
				]
			`);

			// pick the first movable piece, then the first enabled arrow
			const piece = buttons(g.rows).find(
				(b) => /^[1-9A-C]$/.test(b.label!) && !b.disabled,
			)!;
			let r = await click(g.msg, s.alice, piece.custom_id!);
			expect(r.type).toBe(7);
			const arrow = buttons(r.data.components).find(
				(b) => /^[↖↗↙↘]$/.test(b.label!) && !b.disabled,
			)!;
			expect(arrow).toBeDefined();
			r = await click(g.msg, s.alice, arrow.custom_id!);
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"**Checkers**
				=== <@<user:bob>>'s turn (<:bt:<id>>) ===
				<:et:<id>><:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:b1:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:b4:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:b7:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bA:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				=== <@<user:bob>>'s turn (<:bt:<id>>) ==="
			`);

			// now it's bob's turn: alice can't give up, bob can
			const denied = await click(
				g.msg,
				s.alice,
				idFor(r.data.components, "give_up"),
			);
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> You can't do that."`,
			);
			r = await click(g.msg, s.bob, idFor(r.data.components, "give_up"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"**Checkers**
				=== <@<user:alice>> won! (Other p. gave up) ===
				<:et:<id>><:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				<:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>><:bt:<id>>
				<:rt:<id>><:et:<id>><:rt:<id>><:et:<id>><:et:<id>><:et:<id>><:bt:<id>><:et:<id>>
				=== <@<user:alice>> won! (Other p. gave up) ==="
			`);
			expect(layout(r.data.components)).toEqual(["Rules"]);
		});
	});

	// ---------------------------------------------------------------- ultimate tic tac toe

	describe("ultimate tic tac toe", () => {
		it("join → pick a board → play → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!ultimatetictactoe");
			expect(t.discord.redact(g.r.data.content)).toMatchInlineSnapshot(`
				"
				**Ultimate Tic Tac Toe**
				<@<user:alice>>'s turn (❎)
				==============
				🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨1️⃣1️⃣1️⃣⬛2⃣2⃣2⃣⬛3⃣3⃣3⃣🟨
				🟨⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨4⃣4⃣4⃣⬛5⃣5⃣5⃣⬛6⃣6⃣6⃣🟨
				🟨⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨7⃣7⃣7⃣⬛8⃣8⃣8⃣⬛9⃣9⃣9⃣🟨
				🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨🟨
				==============
				"
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3",
				  "4 | 5 | 6",
				  "7 | 8 | 9",
				  "⎌(off) | Rules | Give Up",
				]
			`);

			// pick board 5, then square 1
			let r = await click(g.msg, s.alice, byLabel(g.rows, "5"));
			expect(r.type).toBe(7);
			expect(layout(r.data.components)).toMatchInlineSnapshot(`
				[
				  "1 | 2 | 3",
				  "4 | 5 | 6",
				  "7 | 8 | 9",
				  "⎌ | Rules | Give Up",
				]
			`);
			r = await click(g.msg, s.alice, byLabel(r.data.components, "1"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"
				**Ultimate Tic Tac Toe**
				<@<user:bob>>'s turn (🅾️)
				==============
				🟨🟨🟨🟨🟨⬛⬛⬛⬛⬛⬛⬛⬛
				🟨1️⃣2⃣3⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨4⃣5⃣6⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨7⃣8⃣9⃣🟨⬜⬜⬜⬛⬜⬜⬜⬛
				🟨🟨🟨🟨🟨⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛❎⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				==============
				"
			`);

			const denied = await click(
				g.msg,
				s.alice,
				idFor(r.data.components, "give_up"),
			);
			expect(denied.data.content).toMatch(/You can't do that\.$/);
			r = await click(g.msg, s.bob, idFor(r.data.components, "give_up"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"
				**Ultimate Tic Tac Toe**
				<@<user:alice>> won! (Other player gave up)
				==============
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛❎⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬜⬜⬜⬛⬜⬜⬜⬛⬜⬜⬜⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				==============
				"
			`);
		});

		it("the rules include a link button", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!uttt");
			const r = await click(g.msg, s.bob, idFor(g.rows, "rules"));
			expect(r.data.components[0].components[0]).toMatchObject({
				style: 5,
				url: "https://interpunct.info/help/fun/ultimatetictactoe",
			});
		});
	});

	// ---------------------------------------------------------------- infinite tic tac toe

	describe("infinite tic tac toe", () => {
		it("join → play → out of turn / taken tile", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!infinitetictactoe");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> is starting a game of ∞ **Infinite Tic Tac Toe**"`,
			);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join Game | Cancel | Rules",
				]
			`);
			let r = await click(g.msg, s.bob, byLabel(g.rows, "Join Game"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"<@<user:alice>>'s turn (X)
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛"
			`);
			expect(layout(r.data.components)).toMatchInlineSnapshot(`
				[
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | · | · | · | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				]
			`);

			// tile ids are relative to the centre, which moves to the last tile played
			r = await click(
				g.msg,
				s.alice,
				idFor(r.data.components, "TILE,0,0"),
			);
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"<@<user:bob>>'s turn (O)
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜❎⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬜⬜⬜⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛
				⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛⬛"
			`);
			const rows = r.data.components;
			const notYourTurn = await click(
				g.msg,
				s.alice,
				idFor(rows, "TILE,1,1"),
			);
			expect(notYourTurn.data.content).toMatch(/It's not your turn\.$/);
			const taken = await click(g.msg, s.bob, idFor(rows, "TILE,0,0"));
			expect(taken.data.content).toMatch(
				/You can't play on that tile\.$/,
			);
			// (there is no give up button)
			expect(buttons(rows).some((b) => b.label === "Give Up")).toBe(
				false,
			);
		});
	});

	describe("infinite tic tac toe: the end", () => {
		it("KNOWN BUG: the game-over line calls the O player Y", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!infinitetictactoe");
			const joined = await click(
				g.msg,
				s.bob,
				byLabel(g.rows, "Join Game"),
			);
			// tile ids are relative to the last tile played: X plays (0,0), (1,0), (2,0)
			let rows = joined.data.components as Row[];
			let content = "";
			for (const [user, tile] of [
				[s.alice, "TILE,0,0"],
				[s.bob, "TILE,0,1"],
				[s.alice, "TILE,1,-1"],
				[s.bob, "TILE,0,1"],
				[s.alice, "TILE,1,-1"],
			] as const) {
				const r = await click(g.msg, user, idFor(rows, tile));
				expect(r.type).toBe(7);
				rows = r.data.components as Row[];
				content = t.discord.redact(r.data.content);
			}
			expect(content.split("\n")[0]).toMatchInlineSnapshot(
				`"Winner: <@<user:alice>> (three in a row). Players: X: <@<user:alice>>, Y: <@<user:bob>>"`,
			);
		});
	});

	// ---------------------------------------------------------------- races

	describe("clicks that arrive while the previous one is still being handled", () => {
		it("a click on the new buttons, before the bot has saved the move, sees the move", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			// Discord answers the move's update slowly: the new buttons are already on the message
			// (the test sees them), but the bot is still waiting for the answer
			t.discord.slowResponses.set(
				"POST /interactions/:interaction_id/:token/callback",
				400,
			);
			const move = await click(g.msg, s.alice, byLabel(g.rows, "↑"));
			expect(move.type).toBe(7);
			// alice clicks Give Up on the new message right away: it's bob's turn now
			const denied = await click(
				g.msg,
				s.alice,
				idFor(move.data.components, "give_up"),
			);
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> It's not your turn"`,
			);
		});

		it("a double click on two moves: the first counts, the second redraws the board", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			t.discord.slowResponses.set(
				"POST /interactions/:interaction_id/:token/callback",
				300,
			);
			// alice clicks ↑ and, before the message has changed, ↗️ on the same buttons
			const first = t.discord.clickButton(
				g.msg,
				s.alice,
				byLabel(g.rows, "↑"),
			);
			const second = t.discord.clickButton(
				g.msg,
				s.alice,
				byLabel(g.rows, "↗️"),
			);
			const [r1, r2] = await Promise.all([
				t.discord.waitForInteractionResponse(first),
				t.discord.waitForInteractionResponse(second),
			]);
			expect(r1.type).toBe(7);
			expect(r2.type).toBe(7);
			expect(r2.data.content).toBe(r1.data.content);
			// one move was saved, not two over each other
			const game = await lastGame("PS2");
			expect(game.stage).toBe(2); // joined (1), alice's ↑ (2)
		});
	});

	// ---------------------------------------------------------------- paper soccer

	describe("paper soccer", () => {
		it("join → move → out-of-turn give up → give up", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			expect(t.discord.redact(g.r.data.content)).toMatchInlineSnapshot(`
				"-
				<@<user:alice>>'s turn
				⬛⬛⬛<:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				⬛⬛⬛<:v:<id>><:v:<id>>
				-"
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "↖ | ↑ | ↗️",
				  "← | ·(off) | →",
				  "↙ | ↓ | ↘",
				  "Rules | Give Up",
				]
			`);

			let r = await click(g.msg, s.alice, byLabel(g.rows, "↑"));
			expect(r.type).toBe(7);
			const denied = await click(
				g.msg,
				s.alice,
				idFor(r.data.components, "give_up"),
			);
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> It's not your turn"`,
			);
			r = await click(g.msg, s.bob, idFor(r.data.components, "give_up"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
				"-
				<@<user:alice>> won.
				⬛⬛⬛<:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				<:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>><:v:<id>>
				⬛⬛⬛<:v:<id>><:v:<id>>
				-"
			`);
		});
	});

	describe("paper soccer rules", () => {
		it('KNOWN BUG: the second player\'s line says "wins win"', async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!papersoccer");
			const r = await click(g.msg, s.carol, idFor(g.rows, "rules"));
			expect(t.discord.redact(r.data.content)).toContain(
				"⬇️ <@<user:bob>> wins win by getting the ball to the **bottom** of the screen.",
			);
		});
	});

	// ---------------------------------------------------------------- circle game

	describe("circle game", () => {
		it("join → take circles → last circle wins", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!circlegame");
			expect(t.discord.redact(g.joining.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> is starting a circle game"`,
			);
			expect(t.discord.redact(g.r.data.content)).toMatchInlineSnapshot(`
				"It's your turn <@<user:alice>>
				Try to be the last player to take a circle."
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "·1 | Give Up",
				  "·2 | ·1",
				  "·3 | ·2 | ·1",
				  "·4 | ·3 | ·2 | ·1",
				  "·5 | ·4 | ·3 | ·2 | ·1",
				]
			`);

			// X = alice, O = bob. Take whole rows, bottom up; alice takes the last one.
			let rows = g.rows;
			let r: any;
			const moves: [FakeUser, string][] = [
				[s.alice, "C,5,4"],
				[s.bob, "C,4,3"],
				[s.alice, "C,3,2"],
				[s.bob, "C,2,1"],
				[s.alice, "C,1,0"],
			];
			for (const [who, key] of moves) {
				r = await click(g.msg, who, idFor(rows, key));
				expect(r.type).toBe(7);
				rows = r.data.components;
			}
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> won! (Took the last circle). Players: <@<user:alice>>, <@<user:bob>>"`,
			);
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "·(off)",
				  "·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off)",
				  "·(off) | ·(off) | ·(off) | ·(off) | ·(off)",
				]
			`);
		});

		it("the other player clicking out of turn is told it's not their turn", async () => {
			const s = setup();
			const g = await startAndJoin(s, "ip!circlegame");
			const r = await click(g.msg, s.bob, idFor(g.rows, "C,1,4"));
			expect(t.discord.redact(r.data.content)).toMatch(
				/It's not your turn$/,
			);
		});
	});

	// ---------------------------------------------------------------- calculator

	describe("calculator", () => {
		it("12 + 3 = 15, then ^2", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			expect(g.content).toBe("```\n0\n```");
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "xʸ(off) | ± | ⌫ | AC",
				  "7 | 8 | 9 | ÷(off)",
				  "4 | 5 | 6 | ×(off)",
				  "1 | 2 | 3 | -(off)",
				  "0 | . | =(off) | +(off)",
				]
			`);

			let rows = g.rows;
			const press = async (label: string, who = s.alice) => {
				const r = await click(g.msg, who, byLabel(rows, label));
				expect(r.type).toBe(7);
				rows = r.data.components;
				return r.data.content as string;
			};
			await press("1");
			expect(await press("2")).toBe("```\n12\n```");
			expect(await press("+")).toBe("```\n12 + 0\n```");
			expect(await press("3")).toBe("```\n12 + 3\n```");
			expect(await press("=")).toBe("```\n+ 3 = 15\n```");
			expect(await press("xʸ")).toMatchInlineSnapshot(`
				"\`\`\`
				= 15 ^ 0
				\`\`\`"
			`);
			expect(await press("2")).toMatchInlineSnapshot(`
				"\`\`\`
				= 15²
				\`\`\`"
			`);
			expect(await press("=")).toMatchInlineSnapshot(`
				"\`\`\`
				^ 2 = 225
				\`\`\`"
			`);
			expect(await press("⌫")).toMatchInlineSnapshot(`
				"\`\`\`
				^ 2 = 22
				\`\`\`"
			`);
			expect(await press("AC")).toBe("```\n0\n```");
		});

		it("only the player can press their calculator", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			const r = await click(g.msg, s.bob, byLabel(g.rows, "7"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> This isn't your calculator - make your own."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
			// the player still can
			const mine = await click(g.msg, s.alice, byLabel(g.rows, "7"));
			expect(mine.data.content).toBe("```\n7\n```");
		});

		it("a calculator posted before the check (no player stored) still answers anyone", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			const id = parseInt(
				/#E\|CALC\|(\w+)\|/.exec(
					g.rows[0]!.components[0]!.custom_id!,
				)![1]!,
				36,
			);
			await t.bot.query("update elements set state = ? where id = ?", [
				JSON.stringify({ current: "" }),
				id,
			]);
			const r = await click(g.msg, s.bob, byLabel(g.rows, "7"));
			expect(r.data.content).toBe("```\n7\n```");
		});

		it("= with nothing to calculate is disabled; clicking it anyway errors", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			expect(buttons(g.rows).find((b) => b.label === "=")!.disabled).toBe(
				true,
			);
			const r = await click(g.msg, s.alice, byLabel(g.rows, "="));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> Cannot = nothing"`,
			);
		});

		it("dividing by zero", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!calculator");
			let rows = g.rows;
			let content = "";
			for (const label of ["1", "÷", "0", "="]) {
				const r = await click(g.msg, s.alice, byLabel(rows, label));
				rows = r.data.components;
				content = r.data.content;
			}
			expect(content).toMatchInlineSnapshot(`
				"\`\`\`
				÷ 0 = Infinity
				\`\`\`"
			`);
		});
	});

	// ---------------------------------------------------------------- goi

	describe("goi (Getting Over It)", () => {
		it("renders the start level; moving adds an event (outcomes are random)", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!goi");
			expect(t.discord.redact(g.content)).toMatchInlineSnapshot(`
				"**Getting Over It with Bennett Foddy**
				<:skyreen:<id>><:skyreen:<id>><:skyreen:<id>><:skyreen:<id>>
				<:skyreen:<id>>🌲<:normalpot:<id>><:tree:<id>>
				<:Water:<id>><:Sand:<id>><:Sand:<id>><:Sand:<id>>
				"
			`);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "← | ↑ | →",
				]
			`);
			const move = buttons(g.rows).find((b) => !b.disabled)!;
			const r = await click(g.msg, s.alice, move.custom_id!);
			expect(r.type).toBe(7);
			expect(r.data.content).toMatch(/\n1 - .+$/);
		});

		it("only the player can move", async () => {
			const s = setup();
			const g = await command(s.general, s.alice, "ip!goi");
			const move = buttons(g.rows).find((b) => !b.disabled)!;
			const r = await click(g.msg, s.bob, move.custom_id!);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> This isn't your game - make your own."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});
	});

	// ---------------------------------------------------------------- battleship

	describe("battleship boards from before the game was finished (board setup only)", () => {
		/** A setup board as ip!battleship posted it then, drawn by a press on it. */
		async function legacyBoard(s: ReturnType<typeof setup>) {
			const board = () => ({
				w: 10,
				h: 10,
				tiles: Array.from({ length: 10 }, () =>
					Array.from({ length: 10 }, () => ({
						ship: 0,
						attacked: false,
					})),
				),
			});
			const state = JSON.stringify({
				your_board: board(),
				their_board: board(),
				initiator: s.alice.id,
				crosshair: {},
				who: "your_board",
				ships: [false, true, true, true, true, true],
			});
			await t.bot.query(
				"insert into elements (kind, stage, state, last_used) values ('BTTL', 0, ?, ?)",
				[state, Date.now()],
			);
			const { id } = (
				await t.bot.query<{ id: number | string }>(
					"select max(id) as id from elements where kind = 'BTTL'",
				)
			)[0]!;
			const msg = t.discord.existingMessage(
				s.general,
				t.discord.botUser,
				"",
			);
			// a button the board doesn't have: it draws itself again
			const r = await click(
				msg,
				s.alice,
				`#0#GAME|${Number(id).toString(36)}|BTTL|0|redraw`,
			);
			expect(r.type).toBe(7);
			return {
				msg,
				content: r.data.content as string,
				rows: r.data.components as Row[],
			};
		}

		it("place the carrier", async () => {
			const s = setup();
			const g = await legacyBoard(s);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "Go to their board | Place Ship(off) | Ready(off)",
				  "A | B | C | D | E",
				  "F | G | H | I | J",
				  "1 | 2 | 3 | 4 | 5",
				  "6 | 7 | 8 | 9 | 0",
				]
			`);
			expect(g.content).toMatchInlineSnapshot(`
				".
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

			let rows = g.rows;
			const press = async (key: string, who = s.alice) => {
				const r = await click(g.msg, who, idFor(rows, key));
				if (r.type === 7) rows = r.data.components;
				return r;
			};
			// crosshair at A1
			await press("NUM,x,0");
			await press("NUM,y,0");
			expect(
				buttons(rows).find((b) => b.label === "Place Ship")!.disabled,
			).toBe(false);
			await press("SHIPS");
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "< Back",
				  "🟫🟫🟫🟫🟫 | 🟩🟩🟩🟩 | 🟧🟧🟧 | 🟪🟪🟪 | 🟥🟥",
				  "←(off) | ↓(off) | ↑(off) | →(off)",
				]
			`);
			await press("SHIP,1");
			const r = await press("PUT1,0");
			expect(r.type).toBe(7);
			expect(r.data.content.split("\n")[2]).toMatchInlineSnapshot(
				`"1️⃣🟫🟫🟫🟫🟫🟦🟦🟦🟦🟦"`,
			);
			expect(
				(await savedGame(t.bot, r.data.components)).state.ships,
			).toEqual([false, false, true, true, true, true]);
		});

		it("other users can't touch your board", async () => {
			const s = setup();
			const g = await legacyBoard(s);
			const r = await click(g.msg, s.bob, idFor(g.rows, "NUM,x,0"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> This isn't your game"`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});
	});
});
