// What the games send Discord, as JSON: every game's messages and every answer to its
// buttons, for the text and the slash forms. The snapshot only changes in commits that
// name the change.
//
// Normalised as tests/harness/wire.ts says: only what Discord would show differently counts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";
import { rowsOf as layoutRows } from "../harness/layout";
import { elementButton as gameButton, wireSince } from "../harness/wire";

type Button = { custom_id?: string; label?: string; disabled?: boolean };
type Row = { components: Button[] };

describe("games on the wire", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		const carol = t.discord.makeUser("carol");
		for (const u of [alice, bob, carol]) guild.addMember(u);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, bob, carol };
	}

	/** Everything sent since `mark`, normalised. */
	const wire = (mark: number) => wireSince(t.discord, mark);

	async function text(channel: FakeChannel, user: FakeUser, cmd: string) {
		const mark = t.discord.mark();
		t.discord.userSends(channel, user, cmd);
		await t.discord.waitForBotMessage(channel, { after: mark });
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	async function click(msg: FakeMessage, user: FakeUser, customId: string) {
		const ix = t.discord.clickButton(msg, user, customId);
		return await t.discord.waitForInteractionResponse(ix);
	}

	/** The rows the message shows now (inside its box, for a layout). */
	const rowsOf = (msg: { components?: unknown[] }) =>
		layoutRows(msg) as unknown as Row[];
	const buttons = (rows: Row[]) => rows.flatMap((r) => r.components);
	function named(rows: Row[], name: string): string {
		const b = buttons(rows).find(
			(c) => c.custom_id && gameButton(c.custom_id).endsWith(":" + name),
		);
		if (!b) throw new Error(`no button ${name}`);
		return b.custom_id!;
	}
	const has = (rows: Row[], name: string) =>
		buttons(rows).some(
			(c) => c.custom_id && gameButton(c.custom_id).endsWith(":" + name),
		);

	/**
	 * A two-player game, start to finish as far as a scripted run goes: rules, a cancel
	 * by someone else, joining your own game and its copy, joining, a move out of turn, a
	 * move, giving up, a stale button.
	 */
	async function twoPlayerRun(
		cmd: string,
		firstMove: (rows: Row[]) => Button,
	) {
		const s = setup();
		const mark = t.discord.mark();
		const msg = await text(s.general, s.alice, cmd);
		const start = rowsOf(msg);
		const startName = (n: string, alt: string) => (has(start, n) ? n : alt);
		if (has(start, "rules") || has(start, "RULES"))
			await click(
				msg,
				s.carol,
				named(start, startName("rules", "RULES")),
			);
		await click(msg, s.bob, named(start, startName("end", "CANCEL")));
		const ownJoin = t.discord.clickButton(
			msg,
			s.alice,
			named(start, startName("join", "JOIN")),
		);
		const own = await t.discord.waitForInteractionResponse(ownJoin);
		// joining your own game: a copy in a message only you see, to play alone
		if (own.type === 4 && rowsOf(own.data).length)
			await click(
				t.discord.replyMessage(ownJoin),
				s.alice,
				rowsOf(own.data)[0]!.components[0]!.custom_id!,
			);
		await click(msg, s.bob, named(start, startName("join", "JOIN")));
		const playing = rowsOf(msg);
		const move = firstMove(playing);
		// alice and carol press the board as it was before bob's move
		const beforeMove = t.discord.olderRender(msg);
		await click(msg, s.bob, move.custom_id!);
		await click(beforeMove, s.alice, move.custom_id!);
		const after = rowsOf(msg);
		if (has(after, "give_up")) {
			const beforeGiveUp = t.discord.olderRender(msg);
			await click(msg, s.alice, named(after, "give_up"));
			await click(beforeGiveUp, s.bob, named(after, "give_up"));
		}
		await click(beforeMove, s.carol, move.custom_id!);
		return wire(mark);
	}

	const firstEnabled = (pattern: RegExp) => (rows: Row[]) =>
		buttons(rows).find(
			(b) => !b.disabled && b.label && pattern.test(b.label),
		)!;

	it("tic tac toe", async () => {
		expect(
			await twoPlayerRun("ip!tictactoe", (rows) =>
				buttons(rows).find((b) => b.custom_id?.endsWith("|T,1,1"))!,
			),
		).toMatchSnapshot();
	});

	it("connect 4", async () => {
		expect(
			await twoPlayerRun("ip!connect4", firstEnabled(/^4$/)),
		).toMatchSnapshot();
	});

	it("checkers", async () => {
		expect(
			await twoPlayerRun("ip!checkers", firstEnabled(/^[1-9A-C]$/)),
		).toMatchSnapshot();
	});

	it("ultimate tic tac toe", async () => {
		expect(
			await twoPlayerRun("ip!ultimatetictactoe", firstEnabled(/^5$/)),
		).toMatchSnapshot();
	});

	it("infinite tic tac toe", async () => {
		expect(
			await twoPlayerRun("ip!infinitetictactoe", (rows) =>
				buttons(rows).find((b) => b.custom_id?.endsWith("|TILE,0,0"))!,
			),
		).toMatchSnapshot();
	});

	it("paper soccer", async () => {
		expect(
			await twoPlayerRun("ip!papersoccer", firstEnabled(/^↑$/)),
		).toMatchSnapshot();
	});

	it("circle game", async () => {
		expect(
			await twoPlayerRun("ip!circlegame", (rows) =>
				buttons(rows).find((b) => b.custom_id?.endsWith("|C,1,4"))!,
			),
		).toMatchSnapshot();
	});

	it("calculator", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const msg = await text(s.general, s.alice, "ip!calculator");
		for (const label of ["=", "1", "÷", "0", "=", "±", "⌫", "xʸ", "AC"]) {
			const b = buttons(rowsOf(msg)).find((c) => c.label === label)!;
			await click(msg, s.alice, b.custom_id!);
		}
		expect(wire(mark)).toMatchSnapshot();
	});

	it("battleship: join, a board, placing a ship", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const msg = await text(s.general, s.alice, "ip!battleship");
		const press = (on: FakeMessage, who: FakeUser, name: string) =>
			click(on, who, named(rowsOf(on), name));
		await press(msg, s.carol, "rules");
		await press(msg, s.bob, "join");
		const opened = await press(msg, s.alice, "board");
		const board = t.discord.existingMessage(
			s.general,
			t.discord.botUser,
			"",
		);
		board.components = opened.data.components;
		board.flags = opened.data.flags & ~(1 << 6);
		for (const name of ["num,x,2", "num,y,3", "ships", "ship,2", "put,0,1"])
			await press(board, s.alice, name);
		await press(board, s.alice, "view");
		expect(wire(mark)).toMatchSnapshot();
	});

	it("goi: the start and someone else's press (moves are random)", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const msg = await text(s.general, s.alice, "ip!goi");
		await click(msg, s.bob, named(rowsOf(msg), "GO_up"));
		expect(wire(mark)).toMatchSnapshot();
	});

	it("goi without Use External Emojis", async () => {
		const guild = t.discord.createGuild({
			botPermissions:
				(1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 16n),
		});
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		guild.addMember(alice);
		t.discord.deliverGuild(guild);
		const mark = t.discord.mark();
		await text(general, alice, "ip!goi");
		expect(wire(mark)).toMatchSnapshot();
	});

	it("/play: every game's slash form posts the game in the channel", async () => {
		const s = setup();
		const out: Record<string, unknown> = {};
		for (const game of [
			"tictactoe",
			"checkers",
			"circlegame",
			"papersoccer",
			"ultimatetictactoe",
			"infinitetictactoe",
			"connect4",
			"goi",
		]) {
			const mark = t.discord.mark();
			const ix = t.discord.slashCommand(s.general, s.alice, "play", [
				{ type: 3, name: "game", value: game },
			]);
			await t.discord.waitForInteractionResponse(ix);
			await t.discord.waitForBotMessage(s.general, { after: mark });
			out[game] = wire(mark);
		}
		expect(out).toMatchSnapshot();
	});

	it("/play randomword with a custom word needs trophies", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "randomword" },
			{ type: 3, name: "word", value: "banana" },
		]);
		await t.discord.waitForInteractionResponse(ix);
		expect(wire(mark)).toMatchSnapshot();
	});

	it("/play rock_paper_scissors: join, a third player, can't change, the result", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(ix);
		// /play posts the game in the channel
		await t.discord.waitForBotMessage(s.general, { after: mark });
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const pick = async (who: FakeUser, label: string) => {
			const b = buttons(rowsOf(msg)).find((c) => c.label === label)!;
			return await click(msg, who, b.custom_id!);
		};
		await pick(s.bob, "Scissors");
		await pick(s.carol, "Rock");
		await pick(s.bob, "Paper");
		await pick(s.alice, "Rock");
		// compare without the custom_ids
		const shown = JSON.parse(
			JSON.stringify(wire(mark)).replace(
				/"custom_id":"[^"]*"/g,
				'"custom_id":"<rps>"',
			),
		);
		expect(shown).toMatchSnapshot();
	});

	it("rock paper scissors ties", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(ix);
		await t.discord.waitForBotMessage(s.general, { after: mark });
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		const pick = async (who: FakeUser, label: string) => {
			const b = buttons(rowsOf(msg)).find((c) => c.label === label)!;
			return await click(msg, who, b.custom_id!);
		};
		await pick(s.alice, "Scissors");
		const r = await pick(s.bob, "Scissors");
		expect(t.discord.redact(r.data)).toMatchSnapshot();
	});

	it("debug commands: spooky, help2 and their buttons", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const spooky = await text(s.general, s.alice, "ip!spooky");
		await click(spooky, s.bob, buttons(rowsOf(spooky))[0]!.custom_id!);
		const help2 = await text(s.general, s.alice, "ip!help2");
		await click(help2, s.bob, buttons(rowsOf(help2))[0]!.custom_id!);
		// the safe-mode test buttons, as bob sees them (the first press changes the message)
		const safeButtons = t.discord.olderRender(
			t.discord.botMessageWith(
				s.general,
				["#0#TESTSAFEMODE|error", "#1#TESTSAFEMODE|success"],
				"a message",
			),
		);
		const safe = await click(safeButtons, s.bob, "#0#TESTSAFEMODE|error");
		expect(safe.type).toBe(7);
		await click(safeButtons, s.bob, "#1#TESTSAFEMODE|success");
		expect(
			JSON.parse(
				JSON.stringify(wire(mark)).replace(
					/fancy! a message! neat! \d+/g,
					"fancy! a message! neat! <now>",
				),
			),
		).toMatchSnapshot();
	});

	it("rock paper scissors keeps working after a restart; a libfancy button has expired", async () => {
		const s = setup();
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		await t.discord.waitForInteractionResponse(ix);
		await t.discord.waitForBotMessage(s.general, { after: mark });
		const msg = t.discord.botMessagesIn(s.general).at(-1)!;
		await t.bot.restart();
		const r = await click(msg, s.bob, buttons(rowsOf(msg))[0]!.custom_id!);
		expect(r.type).toBe(7);
		// rock paper scissors under libfancy kept its state in memory
		const fancyId =
			"#0,0#fancylib|t5n2p0|5T+ud1r+Gv/YANrqe8fI0us1Mp88YUDgWq+/55EtMg0";
		const old = await click(
			t.discord.botMessageWith(s.general, [fancyId]),
			s.bob,
			fancyId,
		);
		expect(t.discord.redact(old)).toMatchSnapshot();
	});
});

describe("the game commands' text forms", () => {
	const t = useBot();

	async function setup({ funOff = false } = {}) {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.makeUser("alice");
		guild.addMember(alice);
		// fun is turned off in /settings → General now (`ip!fun disable` only says so)
		if (funOff)
			await t.bot.query(
				"insert into guilds (id, prefix, fun_enabled) values (?, 'ip!', false)",
				[guild.id],
			);
		t.discord.deliverGuild(guild);
		return { guild, general, alice, owner: guild.owner };
	}

	/** The bot's messages for each command (redacted contents; `<board>` for a game). */
	async function replies(
		channel: FakeChannel,
		user: FakeUser,
		cmds: string[],
	): Promise<Record<string, string>> {
		const out: Record<string, string> = {};
		for (const cmd of cmds) {
			const mark = t.discord.mark();
			t.discord.userSends(channel, user, cmd);
			const call = await t.discord.waitForBotMessage(channel, {
				after: mark,
			});
			out[cmd] = call.body.components?.length
				? "<board>"
				: t.discord.redact(call.body.content);
		}
		return out;
	}

	const GAMES = [
		"tictactoe",
		"circlegame",
		"papersoccer",
		"ultimatetictactoe",
		"infinitetictactoe",
		"connect4",
		"checkers",
		"calculator",
		"battleship",
		"goi",
		"spooky",
		"help2",
	];

	it("with words after the name", async () => {
		const s = await setup();
		expect(
			await replies(
				s.general,
				s.alice,
				GAMES.map((g) => `ip!${g} extra words`),
			),
		).toMatchSnapshot();
	});

	it("with fun turned off", async () => {
		const s = await setup({ funOff: true });
		expect(
			await replies(s.general, s.alice, [
				...GAMES.map((g) => `ip!${g}`),
				"ip!trivia",
				"ip!randomword",
			]),
		).toMatchSnapshot();
	});

	it("in DMs (their buttons answer that DMs aren't supported)", async () => {
		const s = await setup();
		const dm = t.discord.dmChannelFor(s.alice);
		expect(await replies(dm, s.alice, GAMES)).toMatchSnapshot();
	});

	it("/play with fun turned off", async () => {
		const s = await setup({ funOff: true });
		const out: Record<string, unknown> = {};
		for (const game of ["tictactoe", "trivia", "randomword", "goi"]) {
			const ix = t.discord.slashCommand(s.general, s.alice, "play", [
				{ type: 3, name: "game", value: game },
			]);
			const r = await t.discord.waitForInteractionResponse(ix);
			out[game] = t.discord.redact(r.data?.content);
		}
		expect(out).toMatchSnapshot();
	});

	it("/play rock_paper_scissors still plays with fun turned off", async () => {
		const s = await setup({ funOff: true });
		const mark = t.discord.mark();
		const ix = t.discord.slashCommand(s.general, s.alice, "play", [
			{ type: 3, name: "game", value: "rock_paper_scissors" },
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.data?.content).toBe("✓");
		await t.discord.waitForBotMessage(s.general, { after: mark });
	});
});
