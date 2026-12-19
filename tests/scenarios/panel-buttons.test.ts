// Buttons on posted messages (src/bot/features/panels/buttons.ts): unknown and inert
// custom_ids, GRANTROLE role buttons, and the old panel commands' notices. The games'
// buttons are in games-buttons.test.ts.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { labelRows, rowsOf, textOf } from "../harness/layout";
import {
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../../sim/fake-discord";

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

describe("panel buttons", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		const carol = t.discord.createUser("carol");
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
				    "content": "<:error:0> This button doesn't exist anymore, so it does nothing. Use the command again to get new buttons.",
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

		it("the inertmenu menu's placeholder buttons are NONE too", async () => {
			const s = setup();
			t.discord.deliverGuild(s.guild);
			const { rows } = await command(s.general, s.alice, "ip!inertmenu");
			expect(labelRows(rows)).toMatchInlineSnapshot(`
				[
				  "Configuration | Games | Tickets | Emoji | Messages",
				  "Channels | Administration | Custom Commands | Log | Fun",
				  "speedrun.com | Quickrank | Autodelete",
				  "Full Help",
				]
			`);
		});
	});

	// ---------------------------------------------------------------- role buttons

	describe("role buttons (GRANTROLE)", () => {
		/** guild where `cool` sits below the bot's role, so the bot can grant it. */
		function roleSetup() {
			const s = setup();
			const botRole = s.guild.botRole;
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
				`"<:error:0> inter·punct can't give <@&<role:cool>>: inter·punct needs Manage Roles, and its highest role must be above that role."`,
			);
		});
	});

	// ---------------------------------------------------------------- the old panel commands

	it("grantrolebtn and the panel editor's commands say they moved to /rolebuttons", async () => {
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
				/Messages with buttons are made in one place now: <\/rolebuttons:\d+>/,
			);
		}
	});

	it("the old panel editor's buttons, on messages posted before /rolebuttons, say where it moved", async () => {
		const s = setup();
		t.discord.deliverGuild(s.guild);
		// the old editor's Edit button (element PANL), on its public message
		const id = "#0#E|PANL|1a|0|root,edit_content";
		const msg = t.discord.botMessageWith(s.general, [id], "panel");
		const start = t.discord.mark();
		const { r } = await click(msg, s.alice, id);
		expect(t.discord.redact(textOf(r.data))).toMatchInlineSnapshot(
			`"These buttons have a new home. The panel editor is </rolebuttons:<id>> now. Its menu opens the panels you saved, and **Post** posts one. To change a message you posted, right-click it → **Apps** → **interpunct** → **Edit buttons**."`,
		);
		expect(r.data.flags).toBe(64);
		// the message stays as it was
		expect(
			t.discord.callsSince(start, (c) => c.method === "PATCH"),
		).toEqual([]);
	});
});
