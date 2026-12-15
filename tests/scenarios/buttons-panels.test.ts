// Buttons on posted messages (src/bot/features/panels/buttons.ts and the games' elements):
// unknown and inert custom_ids, a tic tac toe game played through, GRANTROLE role buttons,
// and the old panel commands' notices.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { savedGame } from "../harness/games";
import { rowsOf, textOf } from "../harness/layout";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const EPHEMERAL = 1 << 6;

type Row = {
	type: 1;
	components: {
		type: number;
		custom_id?: string;
		label?: string;
		style?: number;
		url?: string;
		disabled?: boolean;
	}[];
};

/** All buttons in a component tree, flattened. */
function buttons(rows: Row[]) {
	return rows.flatMap((r) => r.components);
}
/**
 * custom_id of the button whose id ends with `|<name>` (element ids are
 * `#n#E|<kind>|<id>|<stage>|<name>`).
 */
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
/** Labels per row, for readable snapshots. */
function layout(rows: Row[]): string[] {
	return rows.map((r) =>
		r.components
			.map(
				(c) =>
					(c.label ?? "?").replace("​", "·") +
					(c.disabled ? "(off)" : ""),
			)
			.join(" | "),
	);
}

describe("buttons & panels", () => {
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
		return { guild, general, alice, bob, carol, owner: guild.owner };
	}

	/** Send a text command and return the bot's posted message (stored + REST body). */
	async function command(channel: FakeChannel, user: FakeUser, text: string) {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const call = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		const msg = t.discord.botMessagesIn(channel).at(-1)!;
		return { call, msg, rows: rowsOf(call.body) as Row[] };
	}

	async function click(
		msg: FakeMessage,
		user: FakeUser,
		customId: string,
		nth = 0,
	) {
		const ix = t.discord.clickButton(msg, user, customId);
		return {
			ix,
			r: await t.discord.waitForInteractionResponse(ix, { nth }),
		};
	}

	// ---------------------------------------------------------------- dispatch

	describe("button dispatch", () => {
		it("unknown custom_id kinds get an ephemeral error", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			// a button of a kind this version doesn't have
			const id = "#0#BOGUS|whatever";
			const msg = t.discord.botMessageWith(s.general, [id]);
			const { r } = await click(msg, s.alice, id);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
		});

		it('inert panel buttons (action "nothing", id NONE) acknowledge the click and do nothing', async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const msg = t.discord.botMessageWith(
				s.general,
				["#5#NONE"],
				"panel",
			);
			const { r } = await click(msg, s.alice, "#5#NONE");
			expect(r).toEqual({ kind: "callback", type: 6 });
		});

		it("the help2 menu's placeholder buttons are NONE too", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { rows } = await command(s.general, s.alice, "ip!help2");
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "Configuration | Games | Tickets | Emoji | Messages",
				  "Channels | Administration | Custom Commands | Log | Fun",
				  "speedrun.com | Quickrank | Autodelete",
				  "Full Help",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- tic tac toe

	describe("tic tac toe", () => {
		async function start(s: ReturnType<typeof setup>) {
			t.discord.deliverGuild(s.guild);
			const { msg, rows, call } = await command(
				s.general,
				s.alice,
				"ip!tictactoe",
			);
			return { msg, rows, call };
		}

		it("start → join → play to a win", async () => {
			const s = setup();
			const g = await start(s);
			expect(t.discord.redact(textOf(g.call.body))).toMatchInlineSnapshot(
				`
				"### Tic Tac Toe
				<@<user:alice>> wants to play. Anyone can join.
				-# Get three in a row."
			`,
			);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join | Cancel",
				]
			`);

			let { r } = await click(g.msg, s.bob, idFor(g.rows, "join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"It's your turn <@<user:alice>>, You are X"`,
			);
			let rows = rowsOf(r.data) as Row[];
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "· | · | ·",
				  "· | · | ·",
				  "· | · | ·",
				  "Give Up",
				]
			`);

			// X = alice, O = bob. alice takes the top row.
			const moves: [FakeUser, string][] = [
				[s.alice, "T,0,0"],
				[s.bob, "T,0,1"],
				[s.alice, "T,1,0"],
				[s.bob, "T,1,1"],
				[s.alice, "T,2,0"],
			];
			for (const [who, tile] of moves) {
				({ r } = await click(g.msg, who, idFor(rows, tile)));
				expect(r.type).toBe(7);
				rows = rowsOf(r.data);
			}
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<@<user:alice>> won! (Three in a row). Players: X <@<user:alice>>, O <@<user:bob>>"`,
			);
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "X | X | X",
				  "O | O | ·",
				  "· | · | · | Rematch",
				]
			`);

			// the game is stored in the elements table
			const game = await savedGame(t.bot, rows);
			expect(game.kind).toBe("TTT");
			expect(game.state.mode).toBe("won");
		});

		it("clicking an old (stale) button", async () => {
			const s = setup();
			const g = await start(s);
			// carol's client still shows the lobby
			const lobby = t.discord.olderRender(g.msg);
			await click(g.msg, s.bob, idFor(g.rows, "join"));
			// g.rows are stage-0 buttons; the game is at stage 1 now: the press only
			// redraws the game as it is
			const { r } = await click(lobby, s.carol, idFor(g.rows, "join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toBe(
				"It's your turn <@<user:alice>>, You are X",
			);
			expect(rowsOf(r.data)[0]!.components[0]!.custom_id).toMatch(
				/^#0#E\|TTT\|[0-9a-z]+\|1\|/,
			);
		});

		it("the other player clicking out of turn is told it's not their turn", async () => {
			const s = setup();
			const g = await start(s);
			const { r: joined } = await click(
				g.msg,
				s.bob,
				idFor(g.rows, "join"),
			);
			const { r } = await click(
				g.msg,
				s.bob,
				idFor(rowsOf(joined.data), "T,1,1"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> It's not your turn."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("someone outside the game clicking a tile", async () => {
			const s = setup();
			const g = await start(s);
			const { r: joined } = await click(
				g.msg,
				s.bob,
				idFor(g.rows, "join"),
			);
			const { r } = await click(
				g.msg,
				s.carol,
				idFor(rowsOf(joined.data), "T,1,1"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> You're not in this game."`,
			);
		});

		it("joining your own game offers 'play against yourself'", async () => {
			const s = setup();
			const g = await start(s);
			const { r } = await click(g.msg, s.alice, idFor(g.rows, "join"));
			expect(r.type).toBe(4);
			// a private layout: ephemeral and components v2
			expect(r.data.flags).toBe(EPHEMERAL | (1 << 15));
			expect(textOf(r.data)).toBe("You are already in the game.");
			expect(layout(rowsOf(r.data) as Row[])).toEqual([
				"Play against yourself",
			]);
		});

		it("only the starter can cancel", async () => {
			const s = setup();
			const g = await start(s);
			const { r: denied } = await click(
				g.msg,
				s.bob,
				idFor(g.rows, "end"),
			);
			expect(t.discord.redact(textOf(denied.data))).toMatchInlineSnapshot(
				`"<:error:0> Only <@<user:alice>> can cancel."`,
			);
			const { r } = await click(g.msg, s.alice, idFor(g.rows, "end"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(`
				"### Tic Tac Toe
				Canceled by <@<user:alice>>."
			`);
			expect(rowsOf(r.data)).toEqual([]);
		});

		it("give up", async () => {
			const s = setup();
			const g = await start(s);
			const { r: joined } = await click(
				g.msg,
				s.bob,
				idFor(g.rows, "join"),
			);
			const { r } = await click(
				g.msg,
				s.alice,
				idFor(rowsOf(joined.data), "give_up"),
			);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<@<user:bob>> won! (Other player gave up). Players: X <@<user:alice>>, O <@<user:bob>>"`,
			);
		});
	});

	// ---------------------------------------------------------------- role buttons

	describe("role buttons (GRANTROLE)", () => {
		/** guild where `cool` sits below the bot's role, so the bot can grant it. */
		function roleSetup() {
			const s = setup();
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
			const cool = s.guild.addRole("cool");
			botRole.position = 10;
			t.discord.deliverGuild(s.guild);
			// a role button the owner posted (with /panel, or grantrolebtn before it)
			const id = `#0#GRANTROLE|${cool.id}|${s.owner.id}`;
			const msg = t.discord.botMessageWith(s.general, [id], "panel");
			return { ...s, cool, botRole, msg, id };
		}

		it("pressing toggles the role", async () => {
			const s = roleSetup();
			const start = t.discord.mark();
			let { r } = await click(s.msg, s.alice, s.id);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				      "roles": [],
				      "users": [],
				    },
				    "components": [],
				    "content": "You have <@&<role:cool>> now. Press the button again to take it off.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
			expect(
				t.discord
					.callsSince(start, (c) => c.method === "PUT")
					.map((c) => t.discord.redact(c.path)),
			).toEqual([
				"/guilds/<guild:test guild>/members/<user:alice>/roles/<role:cool>",
			]);
			expect(s.guild.members.get(s.alice.id)!.roles).toContain(s.cool.id);

			({ r } = await click(s.msg, s.alice, s.id));
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"Took <@&<role:cool>> off. Press the button again to get it back."`,
			);
			expect(s.guild.members.get(s.alice.id)!.roles).not.toContain(
				s.cool.id,
			);
		});

		it("clicking when the bot can no longer grant the role", async () => {
			const s = roleSetup();
			s.guild.setRolePermissions(
				s.botRole,
				s.botRole.permissions & ~Perm.ManageRoles,
			);
			const { r } = await click(s.msg, s.alice, s.id);
			expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
				`"<:error:0> I can't give <@&<role:cool>>: I need Manage Roles, and my highest role must be above it."`,
			);
		});
	});

	// ---------------------------------------------------------------- the old panel commands

	it("grantrolebtn and the panel editor's commands say they moved to /panel", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		for (const cmd of [
			"ip!grantrolebtn Cool @cool",
			"ip!newpanel",
			"ip!editpanel",
			"ip!sendpanel roles",
		]) {
			const { call } = await command(s.general, s.owner, cmd);
			expect(textOf(call.body), cmd).toMatch(
				/Messages with buttons are made in one place now: <\/panel:\d+>/,
			);
		}
	});
});
