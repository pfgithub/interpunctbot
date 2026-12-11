import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeGuild,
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
 * custom_id of the button whose id ends with `|<name>` (game/panel keys are
 * `#n#GAME|<id>|<kind>|<stage>|<name>`).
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
		return { call, msg, rows: (call.body.components ?? []) as Row[] };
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
			const msg = t.discord.userSends(s.general, s.alice, "some message");
			const { r } = await click(msg, s.alice, "#0#BOGUS|whatever");
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				    },
				    "content": "<:error:<id>> Unsupported button kind \`BOGUS\`.",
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
			const msg = t.discord.userSends(s.general, s.alice, "panel");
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
			expect(t.discord.redact(g.call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> is starting a game of Tic Tac Toe"`,
			);
			expect(layout(g.rows)).toMatchInlineSnapshot(`
				[
				  "Join Game | Cancel",
				]
			`);

			let { r } = await click(g.msg, s.bob, idFor(g.rows, "join"));
			expect(r.type).toBe(7);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"It's your turn <@<user:alice>>, You are X"`,
			);
			let rows: Row[] = r.data.components;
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
				rows = r.data.components;
			}
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<@<user:alice>> won! (Three in a row). Players: X <@<user:alice>>, O: <@<user:bob>>"`,
			);
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "X | X | X",
				  "O | O | ·",
				  "· | · | ·",
				]
			`);

			// the game is stored in the games table
			const games = await t.bot.query<{ data: string }>(
				"select data from games",
			);
			expect(
				games
					.map((row) => dbJson(row.data))
					.some((d) => d.kind === "TTT" && d.state.mode === "won"),
			).toBe(true);
		});

		it("clicking an old (stale) button", async () => {
			const s = setup();
			const g = await start(s);
			await click(g.msg, s.bob, idFor(g.rows, "join"));
			// g.rows are stage-0 buttons; the game is at stage 1 now
			const { r } = await click(g.msg, s.carol, idFor(g.rows, "join"));
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				    },
				    "content": "<:error:<id>> This button is no longer active.",
				    "flags": 64,
				  },
				  "kind": "callback",
				  "type": 4,
				}
			`);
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
				idFor(joined.data.components, "T,1,1"),
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> It's not your turn"`,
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
				idFor(joined.data.components, "T,1,1"),
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> You're not in this game"`,
			);
		});

		it("joining your own game offers 'play against yourself'", async () => {
			const s = setup();
			const g = await start(s);
			const { r } = await click(g.msg, s.alice, idFor(g.rows, "join"));
			expect(r.type).toBe(4);
			expect(r.data.flags).toBe(EPHEMERAL);
			expect(r.data.content).toBe("You are already in the game.");
			expect(layout(r.data.components)).toEqual([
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
			expect(t.discord.redact(denied.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> Only <@<user:alice>> can cancel."`,
			);
			const { r } = await click(g.msg, s.alice, idFor(g.rows, "end"));
			expect(r).toMatchObject({
				type: 7,
				data: { content: "Canceled game.", components: [] },
			});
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
				idFor(joined.data.components, "give_up"),
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<@<user:bob>> won! (Other player gave up.). Players: X <@<user:alice>>, O: <@<user:bob>>"`,
			);
		});
	});

	// ---------------------------------------------------------------- grant role buttons

	describe("grantrolebtn", () => {
		/** guild where `cool` sits below the bot's role, so the bot can grant it. */
		function roleSetup() {
			const s = setup();
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
			const cool = s.guild.addRole("cool");
			botRole.position = 10;
			t.discord.deliverGuild(s.guild);
			return { ...s, cool, botRole };
		}

		it("posts a button that toggles the role", async () => {
			const s = roleSetup();
			const { msg, call, rows } = await command(
				s.general,
				s.owner,
				`ip!grantrolebtn \`Be Cool\` <@&${s.cool.id}>`,
			);
			// fixID() prefixes a process-global counter: #<n>#
			expect(
				JSON.parse(
					JSON.stringify(t.discord.redact(call.body)).replace(
						/#[0-9a-z]+#/g,
						"#n#",
					),
				),
			).toMatchInlineSnapshot(`
				{
				  "allowed_mentions": {
				    "parse": [],
				  },
				  "components": [
				    {
				      "components": [
				        {
				          "custom_id": "#n#GRANTROLE|<role:cool>",
				          "label": "Be Cool",
				          "style": 1,
				          "type": 2,
				        },
				      ],
				      "type": 1,
				    },
				  ],
				  "content": "​",
				  "embeds": [],
				}
			`);

			let start = t.discord.mark();
			let { r } = await click(
				msg,
				s.alice,
				rows[0].components[0].custom_id!,
			);
			expect(t.discord.redact(r)).toMatchInlineSnapshot(`
				{
				  "data": {
				    "allowed_mentions": {
				      "parse": [],
				    },
				    "content": "<:success:<id>> Given role <@&<role:cool>>. Press the button again to undo.",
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

			start = t.discord.mark();
			({ r } = await click(
				msg,
				s.alice,
				rows[0].components[0].custom_id!,
			));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:info:<id>> Removed role <@&<role:cool>>. Press the button again to undo."`,
			);
			expect(s.guild.members.get(s.alice.id)!.roles).not.toContain(
				s.cool.id,
			);
		});

		it("requires manage bot", async () => {
			const s = roleSetup();
			const { call } = await command(
				s.general,
				s.alice,
				`ip!grantrolebtn Cool <@&${s.cool.id}>`,
			);
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(
				`"<@<user:alice>>, <:error:<id>> You need permisison to \`Manage Server\` to use this command"`,
			);
		});

		it("refuses roles above the bot", async () => {
			const s = setup();
			const high = s.guild.addRole("high"); // position 2, above the bot's role (1)
			t.discord.deliverGuild(s.guild);
			const { call } = await command(
				s.general,
				s.owner,
				`ip!grantrolebtn Cool <@&${high.id}>`,
			);
			expect(t.discord.redact(call.body.content)).toMatchInlineSnapshot(`
				"<@<user:owner>>, <:error:<id>> <@<user:bot>>\\'s highest role needs to be higher than the role for me to use it.

				More info\\: - Permissions: \`ip!help /errors/perm\` — Permission errors

				> More Info: <https://interpunct.info/errors/ourperms/manage-roles/not-high-enough>"
			`);
		});

		it("clicking when the bot can no longer grant the role", async () => {
			const s = roleSetup();
			const { msg, rows } = await command(
				s.general,
				s.owner,
				`ip!grantrolebtn Cool <@&${s.cool.id}>`,
			);
			s.guild.setRolePermissions(
				s.botRole,
				s.botRole.permissions & ~Perm.ManageRoles,
			);
			const { r } = await click(
				msg,
				s.alice,
				rows[0].components[0].custom_id!,
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:failure:<id>> There was an error giving you the role <@&<role:cool>>"`,
			);
		});
	});

	// ---------------------------------------------------------------- panel editor

	describe("panel editor", () => {
		/** Click a panel-editor button by key name and return the new component rows. */
		async function step(
			msg: FakeMessage,
			user: FakeUser,
			rows: Row[],
			name: string,
		) {
			const { r, ix } = await click(msg, user, idFor(rows, name));
			return { r, ix, rows: (r.data?.components ?? []) as Row[] };
		}
		async function modal(
			channel: FakeChannel,
			user: FakeUser,
			msg: FakeMessage,
			r: any,
			value: string,
		) {
			expect(r.type).toBe(9);
			const ix = t.discord.submitModal(
				channel,
				user,
				r.data.custom_id,
				value,
				msg,
			);
			const res = await t.discord.waitForInteractionResponse(ix);
			return { r: res, rows: (res.data?.components ?? []) as Row[] };
		}

		/** Build a one-button "grant role" panel, save it to the server as `name`. */
		async function buildAndSave(
			s: ReturnType<typeof setup> & { cool: { id: string } },
			guild: FakeGuild,
			name: string,
		) {
			const { msg, rows: home } = await command(
				s.general,
				s.owner,
				"ip!newpanel",
			);
			expect(layout(home)).toMatchInlineSnapshot(`
				[
				  "Content:(off) | 🖉 Edit",
				  "Buttons:(off) | 🖉 Edit",
				  "🖫 Save Panel | 👁 Preview",
				]
			`);

			// content
			let r: any, rows: Row[];
			({ r } = await step(msg, s.owner, home, "SET_CONTENT"));
			expect(r.data.title).toBe("Text Input");
			({ r, rows } = await modal(
				s.general,
				s.owner,
				msg,
				r,
				"Pick a role!",
			));
			expect(r.type).toBe(7);
			expect(layout(rows)[0]).toBe(
				"Content:(off) | 12/2000 characters | 🖉 Edit",
			);

			// first button → edit_button screen
			({ rows } = await step(msg, s.owner, rows, "EDIT_BUTTONS"));
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "Preview:(off) | Button",
				  "Label:(off) | Set Text | Clear Text | Set Emoji",
				  "Color:(off) | Blurple | Gray | Green | Red",
				  "Action:(off) | Nothing | Role | Link | ▸ More",
				  "🖫 Save | 🗑 Delete",
				]
			`);
			({ r } = await step(msg, s.owner, rows, "SET_TEXT"));
			({ rows } = await modal(s.general, s.owner, msg, r, "Get Cool"));
			({ rows } = await step(msg, s.owner, rows, "SETCOL,accept"));

			// action: role → edit_action → set role via `ip!giverole`
			({ rows } = await step(msg, s.owner, rows, "ACTION,role"));
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "🖫 Save | Nothing | Role | Link | ▸ More",
				  "Role:(off) | 🖉 Edit",
				]
			`);
			const setRole = await step(msg, s.owner, rows, "SET_ROLE");
			expect(setRole.r.type).toBe(7);
			expect(
				t.discord.redact(setRole.r.data.content),
			).toMatchInlineSnapshot(
				`"Please type <:slash:<id>>\`/give role\` or \`ip!giverole {Role name or id}\`"`,
			);
			const before = t.discord.mark();
			t.discord.userSends(s.general, s.owner, "ip!giverole cool");
			const edited = await t.discord.waitForInteractionResponse(
				setRole.ix,
				{ nth: 1 },
			);
			expect(edited.kind).toBe("edit_original");
			rows = edited.data.components;
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "🖫 Save | Nothing | Role | Link | ▸ More",
				  "Role:(off) | @cool | 🖉 Edit",
				]
			`);
			const ack = await t.discord.waitForBotMessage(s.general, {
				after: before,
			});
			expect(t.discord.redact(ack.body.content)).toMatchInlineSnapshot(
				`"<@<user:owner>>, <:success:<id>> ✓ Set."`,
			);

			// back out to home: edit_action -BACK-> edit_button -SAVE-> root -ROOT-> home
			({ rows } = await step(msg, s.owner, rows, "BACK"));
			({ rows } = await step(msg, s.owner, rows, "SAVE"));
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "Get Cool | +",
				  "+ Row | 🖫 Save",
				]
			`);
			({ rows } = await step(msg, s.owner, rows, "ROOT"));

			// save to server
			({ rows } = await step(msg, s.owner, rows, "SAVE"));
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "< Back",
				  "Server Panels:(off) | 🖫 Save to Server",
				  "Your Panels:(off) | 🖫 Save for Yourself",
				]
			`);
			({ r } = await step(msg, s.owner, rows, "SAVE_SERVER"));
			({ r, rows } = await modal(s.general, s.owner, msg, r, name));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:success:<id>> Your panel has been saved."`,
			);
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "Last Save:(off) | Server(off) | roles(off)",
				  "Add server command",
				  "Send | × Close | Keep Editing",
				]
			`);

			const saved = await t.bot.query<{
				owner_id: string;
				name: string;
				data: string;
			}>(
				"select owner_id, name, data from panels where name = ? and owner_id = ?",
				[name, guild.id],
			);
			expect(saved).toHaveLength(1);
			expect(t.discord.redact(dbJson(saved[0].data)))
				.toMatchInlineSnapshot(`
				{
				  "content": "Pick a role!",
				  "rows": [
				    [
				      {
				        "action": {
				          "kind": "role",
				          "role_id": "<role:cool>",
				          "role_name": "cool",
				        },
				        "color": "accept",
				        "label": "Get Cool",
				      },
				    ],
				  ],
				}
			`);
			return { msg, rows };
		}

		function panelSetup() {
			const s = setup();
			const botRole = s.guild.roles.find(
				(r) => r.name === "inter·punct",
			)!;
			const cool = s.guild.addRole("cool");
			botRole.position = 10;
			t.discord.deliverGuild(s.guild);
			return { ...s, cool };
		}

		it("new panel: content, a role button, save to server, send, click", async () => {
			const s = panelSetup();
			const { msg, rows } = await buildAndSave(s, s.guild, "roles");

			// Send replaces the editor message with the real panel
			const { r } = await step(msg, s.owner, rows, "SEND");
			expect(r.type).toBe(7);
			expect(
				t.discord.redact({
					...r.data,
					components: layout(r.data.components),
				}),
			).toMatchInlineSnapshot(`
				{
				  "allowed_mentions": {
				    "parse": [],
				  },
				  "components": [
				    "Get Cool",
				  ],
				  "content": "Pick a role!",
				  "embeds": [],
				}
			`);
			const grant = buttons(r.data.components)[0].custom_id!;
			expect(t.discord.redact(grant)).toMatch(
				/^#\w+#GRANTROLE\|<role:cool>$/,
			);

			// anyone can use the sent panel
			const { r: clicked } = await click(msg, s.carol, grant);
			expect(
				t.discord.redact(clicked.data.content),
			).toMatchInlineSnapshot(
				`"<:success:<id>> Given role <@&<role:cool>>. Press the button again to undo."`,
			);
			expect(s.guild.members.get(s.carol.id)!.roles).toContain(s.cool.id);
		});

		it("only the person editing can press editor buttons", async () => {
			const s = panelSetup();
			const { msg, rows } = await command(
				s.general,
				s.owner,
				"ip!newpanel",
			);
			const { r } = await click(msg, s.alice, idFor(rows, "SET_CONTENT"));
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:<id>> This is not your panel."`,
			);
			expect(r.data.flags).toBe(EPHEMERAL);
		});

		it("sendpanel lists saved server panels and sends one", async () => {
			const s = panelSetup();
			await buildAndSave(s, s.guild, "roles");
			const { msg, rows } = await command(
				s.general,
				s.owner,
				"ip!sendpanel",
			);
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "+ New",
				  "Server Panels:(off) | roles",
				  "Your Panels:(off)",
				]
			`);
			const { r } = await click(msg, s.owner, idFor(rows, "SAVEg,0"));
			expect(r.type).toBe(7);
			expect(layout(r.data.components)).toEqual(["Get Cool"]);
			expect(r.data.content).toBe("Pick a role!");
		});

		it("editpanel without manage-bot hides server panels", async () => {
			const s = panelSetup();
			const { rows } = await command(s.general, s.alice, "ip!editpanel");
			expect(layout(rows)).toMatchInlineSnapshot(`
				[
				  "+ New",
				  "Server Panels:(off) | You do not have permission(off)",
				  "Your Panels:(off)",
				]
			`);
		});

		it("preview shows the panel ephemerally", async () => {
			const s = panelSetup();
			const { msg, rows } = await command(
				s.general,
				s.owner,
				"ip!newpanel",
			);
			const { r } = await click(msg, s.owner, idFor(rows, "PREVIEW"));
			expect(r).toMatchObject({
				type: 4,
				data: { flags: EPHEMERAL, content: "​", components: [] },
			});
		});
	});
});
