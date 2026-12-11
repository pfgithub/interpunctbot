// The panel editor, role buttons and the old panel prompts on the wire: every editor
// screen, prompt and answer, the slash forms, and what the role buttons do when pressed.
// Written before the panels moved to the command framework, so the move can be checked
// against it: the snapshot only changes in commits that name the change.
//
// Normalised as tests/harness/wire.ts says; also a modal's custom_id (an in-memory key
// before the port), the "… ms ago" of the overwrite question and its button's color, and
// internal error codes.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { Perm, type FakeMessage, type FakeUser } from "../harness/fake-discord";
import { elementButton, wireSince } from "../harness/wire";

type Button = { custom_id?: string; label?: string; disabled?: boolean };
type Row = { components: Button[] };

describe("panels on the wire", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		botRole.position = 10;
		const cool = guild.addRole("cool");
		const high = guild.addRole("high");
		high.position = 20;
		const mods = guild.addRole("mods", Perm.ManageGuild | Perm.ManageRoles);
		mods.position = 5;
		const managers = guild.addRole("managers", Perm.ManageGuild);
		const alice = t.discord.makeUser("alice");
		const bob = t.discord.makeUser("bob");
		const mod = t.discord.makeUser("mod");
		const manager = t.discord.makeUser("manager");
		guild.addMember(alice);
		guild.addMember(bob);
		guild.addMember(mod, [mods]);
		guild.addMember(manager, [managers]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			general,
			botRole,
			cool,
			high,
			mods,
			alice,
			bob,
			mod,
			manager,
			owner: guild.owner,
		};
	}

	/** What changes from run to run (or only by the port's internals) made stable. */
	function stable(value: unknown): unknown {
		if (typeof value === "string")
			return value
				.replace(/\d+ ms ago/g, "<n> ms ago")
				.replace(/(rror [Cc]ode(?:\*\*: | ))`\w+`/g, "$1`<code>`");
		if (Array.isArray(value)) return value.map(stable);
		if (!value || typeof value !== "object") return value;
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) out[k] = stable(v);
		// green if the save stored the same time it remembers; the old code read the
		// clock twice, so a millisecond apart made it red
		if (out.label === "Overwrite") out.style = "3 or 4";
		// a modal's custom_id: an in-memory key before the port, an element's after
		if (out.type === 9 && out.data && typeof out.data === "object")
			out.data = { ...out.data, custom_id: "<modal>" };
		return out;
	}

	function wire(mark: number): unknown[] {
		return wireSince(t.discord, mark).map(stable);
	}

	async function text(channel: { id: string }, user: FakeUser, cmd: string) {
		const ch = t.discord.channels.get(channel.id)!;
		const mark = t.discord.mark();
		t.discord.userSends(ch, user, cmd);
		await t.discord.waitForBotMessage(ch, { after: mark });
		return t.discord.botMessagesIn(ch).at(-1)!;
	}

	/** Every answer to a text command (a command that posts one message, then replies). */
	async function settle() {
		await new Promise((r) => setTimeout(r, 300));
	}

	async function click(msg: FakeMessage, user: FakeUser, customId: string) {
		const ix = t.discord.clickButton(msg, user, customId);
		return await t.discord.waitForInteractionResponse(ix);
	}

	const rowsOf = (msg: FakeMessage) => msg.components as unknown as Row[];
	const buttons = (rows: Row[]) => rows.flatMap((r) => r.components);
	function named(rows: Row[], name: string): string {
		const b = buttons(rows).find(
			(c) =>
				c.custom_id && elementButton(c.custom_id).endsWith(":" + name),
		);
		if (!b)
			throw new Error(
				`no button ${name} in ${buttons(rows)
					.map((c) => c.custom_id && elementButton(c.custom_id))
					.join(", ")}`,
			);
		return b.custom_id!;
	}
	const press = (msg: FakeMessage, user: FakeUser, name: string) =>
		click(msg, user, named(rowsOf(msg), name));

	/** Opens the modal behind `name` and submits `value`; returns the submit's answer. */
	async function typeIn(
		msg: FakeMessage,
		user: FakeUser,
		name: string,
		value: string,
	) {
		const opened = await press(msg, user, name);
		expect(opened.type).toBe(9);
		const ix = t.discord.submitModal(
			t.discord.channels.get(msg.channel_id)!,
			user,
			opened.data.custom_id,
			value,
			msg,
		);
		return await t.discord.waitForInteractionResponse(ix);
	}

	/** Opens the labelled modal behind `name` and submits `fields`; returns the answer. */
	async function ask(
		msg: FakeMessage,
		user: FakeUser,
		name: string,
		fields: Record<
			string,
			{ type: number; value?: string; values?: string[] }
		>,
	) {
		const opened = await press(msg, user, name);
		expect(opened.type).toBe(9);
		const ix = t.discord.submitLabelledModal(
			t.discord.channels.get(msg.channel_id)!,
			user,
			opened.data.custom_id,
			fields,
			{ message: msg },
		);
		return await t.discord.waitForInteractionResponse(ix);
	}

	describe("the panel editor", () => {
		it("every editing screen", async () => {
			const s = setup();
			const mark = t.discord.mark();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			await press(ed, s.owner, "PREVIEW");
			await typeIn(ed, s.owner, "SET_CONTENT", "Hello **panel**");
			await press(ed, s.owner, "show_content");
			// the first button: straight to its screen
			await press(ed, s.owner, "EDIT_BUTTONS");
			await press(ed, s.owner, "PREVIEW_CLICK");
			await typeIn(ed, s.owner, "SET_TEXT", "x".repeat(81));
			await typeIn(ed, s.owner, "SET_TEXT", "First");
			await press(ed, s.owner, "CLR_TEXT");
			await typeIn(ed, s.owner, "SET_TEXT", "First");
			await press(ed, s.owner, "SETCOL,deny");
			await press(ed, s.owner, "SETCOL,primary");
			await typeIn(ed, s.owner, "ACTION,link", "ftp://example.com");
			await typeIn(ed, s.owner, "ACTION,link", "https://example.com/");
			await press(ed, s.owner, "ACTION,nothing");
			await press(ed, s.owner, "ACTION_more");
			// the action screen
			await press(ed, s.owner, "ACTION,role");
			await press(ed, s.owner, "ACTION,link");
			await press(ed, s.owner, "ACTION,nothing");
			await press(ed, s.owner, "ACTION,role");
			await press(ed, s.owner, "BACK");
			await press(ed, s.owner, "SAVE");
			// rows and buttons
			await typeIn(ed, s.owner, "ADDBTN,0", "Second");
			await press(ed, s.owner, "DELETE");
			for (let i = 0; i < 4; i++) {
				await typeIn(ed, s.owner, "ADDBTN,0", "B" + i);
				await press(ed, s.owner, "SAVE");
			}
			for (let i = 0; i < 4; i++) {
				await typeIn(ed, s.owner, "ADDROW", "R" + i);
				await press(ed, s.owner, "SAVE");
			}
			await press(ed, s.owner, "SHOWLAST");
			await press(ed, s.owner, "EDITBTN,4,0");
			await press(ed, s.owner, "DELETE");
			await press(ed, s.owner, "EDITBTN,0,1");
			await press(ed, s.owner, "SAVE");
			await press(ed, s.owner, "ROOT");
			// home, with buttons: their count is an inert button
			await press(ed, s.owner, "PREVIEW");
			await click(ed, s.owner, named(rowsOf(ed), "show_content"));
			// a button name the editor doesn't have draws it again
			await click(
				ed,
				s.owner,
				named(rowsOf(ed), "PREVIEW").replace(/PREVIEW$/, "NOPE"),
			);
			// someone else
			await press(ed, s.alice, "SET_CONTENT");
			expect(wire(mark)).toMatchSnapshot();
		});

		it("the role and emoji modals", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const theirs = other.addRole("theirs");
			t.discord.deliverGuild(other);
			const ed = await text(s.general, s.owner, "ip!newpanel");
			await press(ed, s.owner, "EDIT_BUTTONS");
			const mark = t.discord.mark();
			const emoji = (value: string) => ({ emoji: { type: 4, value } });
			await ask(ed, s.owner, "SET_EMOJI", emoji("nope"));
			await ask(
				ed,
				s.owner,
				"SET_EMOJI",
				emoji("<:a:1234567890123456> <:b:1234567890123457>"),
			);
			await ask(
				ed,
				s.owner,
				"SET_EMOJI",
				emoji("<:a:123456789012345678>"),
			);
			await press(ed, s.owner, "CLR_EMOJI");
			await press(ed, s.owner, "ACTION,role");
			const role = (id: string) => ({ role: { type: 6, values: [id] } });
			// a role the bot can't give, another server's, @everyone
			for (const id of [s.high.id, theirs.id, s.guild.id])
				await ask(ed, s.owner, "SET_ROLE", role(id));
			await ask(ed, s.owner, "SET_ROLE", role(s.cool.id));
			// anyone may see which role it is
			await press(ed, s.alice, "SHOW_ROLE");
			// the Cancel button of the old prompts draws the editor again
			await click(
				ed,
				s.owner,
				named(rowsOf(ed), "SHOW_ROLE").replace(
					/SHOW_ROLE$/,
					"*RELOAD*",
				),
			);
			// the role of a member who can't give it
			const mod = await text(s.general, s.mod, "ip!newpanel");
			await press(mod, s.mod, "EDIT_BUTTONS");
			await press(mod, s.mod, "ACTION,role");
			await ask(mod, s.mod, "SET_ROLE", role(s.high.id));
			// the commands that answered the old prompts
			await text(s.general, s.owner, "ip!giverole cool");
			await text(s.general, s.owner, "ip!givetext hi");
			await text(
				s.general,
				s.owner,
				"ip!giveemoji <:a:123456789012345678>",
			);
			expect(wire(mark)).toMatchSnapshot();
		});

		it("saving: yourself, the server, overwriting, a server command", async () => {
			const s = setup();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			await typeIn(ed, s.owner, "SET_CONTENT", "Saved panel");
			const mark = t.discord.mark();
			await press(ed, s.owner, "SAVE");
			await press(ed, s.owner, "BACK");
			await press(ed, s.owner, "SAVE");
			await typeIn(ed, s.owner, "SAVE_YOU", "n".repeat(61));
			await typeIn(ed, s.owner, "SAVE_YOU", "mine");
			await press(ed, s.owner, "CONTINUE");
			await press(ed, s.owner, "SAVE");
			await press(ed, s.owner, "SAVE_AUTO");
			await press(ed, s.owner, "CONTINUE");
			await press(ed, s.owner, "SAVE");
			// saving over a listed panel asks first
			await press(ed, s.owner, "SAVEu,0");
			await press(ed, s.owner, "PREVIEW_THIS");
			await press(ed, s.owner, "PREVIEW_OTHER");
			await press(ed, s.owner, "CLOSE");
			await press(ed, s.owner, "SAVEu,0");
			await press(ed, s.owner, "OVERWRITE");
			await press(ed, s.owner, "CONTINUE");
			await press(ed, s.owner, "SAVE");
			// saving under a name that exists asks too
			await typeIn(ed, s.owner, "SAVE_YOU", "mine");
			await press(ed, s.owner, "OVERWRITE");
			await press(ed, s.owner, "CONTINUE");
			await press(ed, s.owner, "SAVE");
			await typeIn(ed, s.owner, "SAVE_SERVER", "roles");
			await typeIn(ed, s.owner, "ADDSERVERCMD", " ");
			await typeIn(ed, s.owner, "ADDSERVERCMD", "__proto__");
			await typeIn(ed, s.owner, "ADDSERVERCMD", "RolesPanel");
			await typeIn(ed, s.owner, "ADDSERVERCMD", "rolespanel");
			await text(s.general, s.alice, "ip!rolespanel");
			await press(ed, s.owner, "SEND");
			expect(wire(mark)).toMatchSnapshot();
			const saved = await t.bot.query<{
				owner_id: string;
				name: string;
				created_by: string;
				data: unknown;
			}>(
				"select owner_id, name, created_by, data from panels order by name",
			);
			expect(
				t.discord.redact(
					saved.map((r) => ({ ...r, data: dbJson(r.data) })),
				),
			).toMatchSnapshot();
		});

		it("closing, and saving to the server without permission", async () => {
			const s = setup();
			const mark = t.discord.mark();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			await press(ed, s.owner, "SAVE");
			await typeIn(ed, s.owner, "SAVE_YOU", "x");
			await press(ed, s.owner, "CLOSE");
			const mine = await text(s.general, s.manager, "ip!newpanel");
			await press(mine, s.manager, "SAVE");
			const alices = await text(s.general, s.alice, "ip!newpanel");
			await press(alices, s.alice, "SAVE");
			expect(wire(mark)).toMatchSnapshot();
		});

		it("editpanel and sendpanel: the lists, loading, sending", async () => {
			const s = setup();
			const panel = (n: string, content: string) =>
				JSON.stringify({
					content,
					rows: [
						[
							{
								color: "accept",
								label: "Get " + n,
								action: {
									kind: "role",
									role_id: s.cool.id,
									role_name: "cool",
								},
							},
						],
					],
				});
			for (let i = 0; i < 9; i++) {
				await t.bot.query(
					"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
					[
						s.guild.id,
						"g" + i,
						s.owner.id,
						i,
						panel("g" + i, "server " + i),
					],
				);
				await t.bot.query(
					"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
					[
						s.owner.id,
						"u" + i,
						s.owner.id,
						i,
						panel("u" + i, "own " + i),
					],
				);
			}
			const mark = t.discord.mark();
			const edit = await text(s.general, s.owner, "ip!editpanel");
			await press(edit, s.owner, "SAVEg_more");
			await press(edit, s.owner, "SAVEg,1");
			await press(edit, s.owner, "SAVE");
			await press(edit, s.owner, "SAVEg,0");
			await press(edit, s.owner, "CLOSE");
			const send = await text(s.general, s.owner, "ip!sendpanel");
			await t.bot.query("delete from panels where name = ?", ["g8"]);
			await press(send, s.owner, "SAVEg,0");
			await press(send, s.owner, "NEW");
			const send2 = await text(s.general, s.owner, "ip!sendpanel");
			await press(send2, s.owner, "SAVEu,0");
			// a member who can't give the panel's role
			const send3 = await text(s.general, s.manager, "ip!sendpanel");
			await press(send3, s.manager, "SAVEg,0");
			const edit2 = await text(s.general, s.alice, "ip!editpanel");
			await press(edit2, s.alice, "NEW");
			expect(wire(mark)).toMatchSnapshot();
		});

		it("previews and sends with roles that can't be given", async () => {
			const s = setup();
			const content = (role: string, name: string) => ({
				color: "primary",
				label: name,
				action: { kind: "role", role_id: role, role_name: name },
			});
			await t.bot.query(
				"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
				[
					s.guild.id,
					"bad",
					s.owner.id,
					1,
					JSON.stringify({
						rows: [
							[
								content("1234567890123456", "gone"),
								content(s.high.id, "high"),
								content(s.cool.id, "cool"),
								{
									color: "secondary",
									label: "",
									emoji: "123456789012345678",
									action: { kind: "link", url: "ftp://nope" },
								},
								{
									color: "deny",
									label: "Soon",
									action: { kind: "open_ticket" },
								},
							],
						],
					}),
				],
			);
			const mark = t.discord.mark();
			const ed = await text(s.general, s.manager, "ip!editpanel");
			await press(ed, s.manager, "SAVEg,0");
			const preview = await press(ed, s.manager, "PREVIEW");
			await press(ed, s.manager, "SAVE");
			await press(ed, s.manager, "BACK");
			await press(ed, s.manager, "EDIT_BUTTONS");
			await press(ed, s.manager, "EDITBTN,0,4");
			const send = await text(s.general, s.owner, "ip!sendpanel");
			await press(send, s.owner, "SAVEg,0");
			const previewed = buttons(preview.data.components);
			expect(wire(mark)).toMatchSnapshot();
			// the preview's buttons
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const pressed = t.discord.mark();
			for (const b of previewed)
				if (b.custom_id) await click(msg, s.alice, b.custom_id);
			expect(wire(pressed)).toMatchSnapshot();
		});

		it("text commands in DMs and with fun turned off", async () => {
			const s = setup();
			const dm = t.discord.dmChannelFor(s.alice);
			const mark = t.discord.mark();
			for (const cmd of [
				"ip!newpanel",
				"ip!editpanel",
				"ip!sendpanel",
				"ip!grantrolebtn x <@&1>",
				"ip!giverole x",
			])
				await text(dm, s.alice, cmd);
			await settle();
			await text(s.general, s.owner, "ip!fun disable");
			for (const cmd of [
				"ip!newpanel",
				"ip!editpanel",
				"ip!sendpanel",
				"ip!giverole cool",
				"ip!giveemoji <:a:123456789012345678>",
				"ip!givetext hi",
			])
				await text(s.general, s.owner, cmd);
			expect(wire(mark)).toMatchSnapshot();
		});

		it("a text box opened before a restart still works", async () => {
			const s = setup();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			const opened = await press(ed, s.owner, "SET_CONTENT");
			await t.bot.restart();
			const mark = t.discord.mark();
			const ix = t.discord.submitModal(
				s.general,
				s.owner,
				opened.data.custom_id,
				"after the restart",
				ed,
			);
			await t.discord.waitForInteractionResponse(ix);
			await typeIn(ed, s.owner, "SET_CONTENT", "after the restart");
			expect(wire(mark)).toMatchSnapshot();
		});

		it("an editor's buttons as main posted them (GAME|…|PANL|…) work", async () => {
			const s = setup();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			/** the button `name` with the custom_id main gave it */
			const old = (name: string) => {
				const m = /^(#.+?#)?E\|PANL\|(\w+)\|(\d+)\|(.*)$/.exec(
					named(rowsOf(ed), name),
				);
				if (!m) throw new Error("not an element id: " + name);
				return `${m[1] ?? ""}GAME|${m[2]}|PANL|${m[3]}|${m[4]}`;
			};
			// the editor's buttons by name, without the stage
			const shown = () =>
				buttons(rowsOf(ed)).map((b) =>
					b.custom_id
						? elementButton(b.custom_id).replace(/:\d+:/, ":")
						: b.label,
				);
			// a text box
			const opened = await click(ed, s.owner, old("SET_CONTENT"));
			expect(opened.type).toBe(9);
			const typed = await t.discord.waitForInteractionResponse(
				t.discord.submitModal(
					s.general,
					s.owner,
					opened.data.custom_id,
					"from an old editor",
					ed,
				),
			);
			expect(typed.type).toBe(7);
			// a screen change, then the role modal
			expect((await click(ed, s.owner, old("EDIT_BUTTONS"))).type).toBe(
				7,
			);
			await click(ed, s.owner, old("ACTION,role"));
			const roleModal = await click(ed, s.owner, old("SET_ROLE"));
			expect(roleModal.type).toBe(9);
			const chosen = await t.discord.waitForInteractionResponse(
				t.discord.submitLabelledModal(
					s.general,
					s.owner,
					roleModal.data.custom_id,
					{ role: { type: 6, values: [s.cool.id] } },
					{ message: ed },
				),
			);
			expect(chosen.type).toBe(7);
			expect(shown()).toContain("PANL:SHOW_ROLE");
			// someone else, and the Cancel of main's role and emoji prompts
			const theirs = await click(ed, s.alice, old("SHOW_ROLE"));
			expect(t.discord.redact(theirs.data.content)).toBe(
				"<@&<role:cool>>",
			);
			const before = shown();
			const cancel = await click(
				ed,
				s.owner,
				old("SHOW_ROLE").replace(/SHOW_ROLE$/, "*RELOAD*"),
			);
			expect(cancel.type).toBe(7);
			expect(shown()).toEqual(before);
		});

		it("editpanel and sendpanel with a panel name open or send it", async () => {
			const s = setup();
			const save = (
				owner: string,
				name: string,
				content: string,
				withRole = true,
			) =>
				t.bot.query(
					"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
					[
						owner,
						name,
						s.owner.id,
						1,
						JSON.stringify({
							content,
							rows: withRole
								? [
										[
											{
												color: "accept",
												label: "Get Cool",
												action: {
													kind: "role",
													role_id: s.cool.id,
													role_name: "cool",
												},
											},
										],
									]
								: [],
						}),
					],
				);
			await save(s.guild.id, "roles", "Server roles");
			await save(s.mod.id, "roles", "Mod's own");
			await save(s.alice.id, "mine", "Alice's own", false);
			await save(s.alice.id, "role", "Alice's role panel");
			const mark = t.discord.mark();
			await text(s.general, s.owner, "ip!sendpanel roles");
			const ed = await text(s.general, s.owner, "ip!editpanel roles");
			await press(ed, s.owner, "SAVE");
			await text(s.general, s.owner, "ip!sendpanel nothing");
			// the server's panel comes first for those who manage the bot
			await text(s.general, s.mod, "ip!sendpanel roles");
			// others find only their own
			await text(s.general, s.alice, "ip!sendpanel mine");
			await text(s.general, s.alice, "ip!editpanel roles");
			// someone who can't give the role
			await text(s.general, s.alice, "ip!sendpanel role");
			const ix = t.discord.slashCommand(s.general, s.owner, "panel", [
				{
					type: 1,
					name: "send",
					options: [{ type: 3, name: "name", value: "roles" }],
				},
			]);
			await t.discord.waitForInteractionResponse(ix);
			await settle();
			expect(wire(mark)).toMatchSnapshot();
		});

		it("saving over a server panel checks again who may save there", async () => {
			const s = setup();
			// (the json column: text on SQLite, parsed on Postgres)
			const stored = async () =>
				dbJson<{ content?: string }>(
					(
						await t.bot.query<{ data: unknown }>(
							"select data from panels where owner_id = ? and name = ?",
							[s.guild.id, "p"],
						)
					)[0]!.data,
				).content ?? "";
			const ed = await text(s.general, s.mod, "ip!newpanel");
			await press(ed, s.mod, "SAVE");
			await typeIn(ed, s.mod, "SAVE_SERVER", "p");
			await press(ed, s.mod, "CONTINUE");
			await typeIn(
				ed,
				s.mod,
				"SET_CONTENT",
				"after losing Manage Server",
			);
			await press(ed, s.mod, "SAVE");
			await press(ed, s.mod, "SAVEg,0");
			// here, after losing Manage Server
			s.guild.setRolePermissions(s.mods, Perm.ManageRoles);
			await settle();
			const refused = await press(ed, s.mod, "OVERWRITE");
			expect(t.discord.redact(refused.data.content)).toBe(
				'<:error:<id>> You need permission to manage the bot to save to this server. ("manage server" permission)',
			);
			expect(await stored()).not.toContain("after losing Manage Server");
			// from another server, where the mod is a member without permissions
			s.guild.setRolePermissions(
				s.mods,
				Perm.ManageGuild | Perm.ManageRoles,
			);
			await settle();
			const other = t.discord.createGuild();
			const otherChannel = other.addChannel("general");
			other.addMember(s.mod);
			t.discord.deliverGuild(other);
			const there = t.discord.userSends(otherChannel, s.mod, "hi");
			const forged = await click(
				there,
				s.mod,
				named(rowsOf(ed), "OVERWRITE"),
			);
			expect(forged.data.content).toBe(refused.data.content);
			expect(await stored()).not.toContain("after losing Manage Server");
			// and in the server itself, with Manage Server, it saves
			expect((await press(ed, s.mod, "OVERWRITE")).type).toBe(7);
			expect(await stored()).toContain("after losing Manage Server");
		});

		it("a list of server panels checks again who may open them", async () => {
			const s = setup();
			await t.bot.query(
				"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
				[
					s.guild.id,
					"secret",
					s.owner.id,
					1,
					JSON.stringify({ content: "not sent yet", rows: [] }),
				],
			);
			const list = await text(s.general, s.mod, "ip!editpanel");
			s.guild.setRolePermissions(s.mods, Perm.ManageRoles);
			await settle();
			const refused = await press(list, s.mod, "SAVEg,0");
			expect(t.discord.redact(refused.data.content)).toBe(
				"<:error:<id>> You need permission to manage the bot to use this server's panels.",
			);
			// a list from before, pressed in another server
			s.guild.setRolePermissions(
				s.mods,
				Perm.ManageGuild | Perm.ManageRoles,
			);
			await settle();
			const other = t.discord.createGuild();
			const otherChannel = other.addChannel("general");
			other.addMember(s.mod);
			t.discord.deliverGuild(other);
			const there = t.discord.userSends(otherChannel, s.mod, "hi");
			const forged = await click(
				there,
				s.mod,
				named(rowsOf(list), "SAVEg,0"),
			);
			expect(forged.data.content).toBe(refused.data.content);
			// with Manage Server here, it opens
			expect((await press(list, s.mod, "SAVEg,0")).type).toBe(7);
		});

		it("a server command can't take the name of any built-in command", async () => {
			const s = setup();
			const ed = await text(s.general, s.owner, "ip!newpanel");
			await press(ed, s.owner, "SAVE");
			await typeIn(ed, s.owner, "SAVE_SERVER", "p");
			for (const name of ["help", "Rank"]) {
				const r = await typeIn(ed, s.owner, "ADDSERVERCMD", name);
				expect(t.discord.redact(r.data.content)).toBe(
					"<:error:<id>> That command is already built into interpunct bot. Pick a different name.",
				);
			}
		});
	});

	describe("slash forms", () => {
		it("/panel new, edit, send; /button role; /give (gone)", async () => {
			const s = setup();
			const mark = t.discord.mark();
			const run = async (
				user: FakeUser,
				name: string,
				options: unknown[],
			) => {
				const ix = t.discord.slashCommand(
					s.general,
					user,
					name,
					options,
				);
				await t.discord.waitForInteractionResponse(ix);
				await settle();
			};
			await run(s.owner, "panel", [
				{ type: 1, name: "new", options: [] },
			]);
			await run(s.owner, "panel", [
				{
					type: 1,
					name: "edit",
					options: [{ type: 3, name: "name", value: "x" }],
				},
			]);
			await run(s.owner, "panel", [
				{ type: 1, name: "send", options: [] },
			]);
			await run(s.owner, "button", [
				{
					type: 1,
					name: "role",
					options: [
						{ type: 3, name: "name", value: "Be Cool" },
						{ type: 8, name: "role", value: s.cool.id },
					],
				},
			]);
			await run(s.alice, "button", [
				{
					type: 1,
					name: "role",
					options: [
						{ type: 3, name: "name", value: "Be Cool" },
						{ type: 8, name: "role", value: s.cool.id },
					],
				},
			]);
			await run(s.owner, "give", [
				{
					type: 1,
					name: "role",
					options: [{ type: 8, name: "role", value: s.cool.id }],
				},
			]);
			await run(s.owner, "give", [
				{
					type: 1,
					name: "emoji",
					options: [{ type: 3, name: "emoji", value: "nope" }],
				},
			]);
			await run(s.owner, "give", [
				{
					type: 1,
					name: "text",
					options: [{ type: 3, name: "text", value: "hi" }],
				},
			]);
			expect(wire(mark)).toMatchSnapshot();
		});
	});

	describe("role buttons", () => {
		it("grantrolebtn's checks", async () => {
			const s = setup();
			const mark = t.discord.mark();
			// Manage Server without Manage Roles
			await text(
				s.general,
				s.manager,
				`ip!grantrolebtn x <@&${s.cool.id}>`,
			);
			// Manage Roles, but the role is above theirs
			await text(s.general, s.mod, `ip!grantrolebtn x <@&${s.high.id}>`);
			await text(s.general, s.owner, "ip!grantrolebtn x");
			await text(s.general, s.owner, "ip!grantrolebtn `x");
			// the bot without Manage Roles in this channel only
			const overwrite = (deny: bigint) => {
				s.general.permission_overwrites = [
					{ id: s.botRole.id, type: 0, allow: 0n, deny },
				];
				t.discord.dispatch("CHANNEL_UPDATE", {
					id: s.general.id,
					guild_id: s.guild.id,
					type: 0,
					name: s.general.name,
					permission_overwrites: [
						{
							id: s.botRole.id,
							type: 0,
							allow: "0",
							deny: String(deny),
						},
					],
				});
			};
			overwrite(Perm.ManageRoles);
			await settle();
			await text(
				s.general,
				s.owner,
				`ip!grantrolebtn x <@&${s.cool.id}>`,
			);
			overwrite(0n);
			// the bot without Manage Roles at all
			s.guild.setRolePermissions(s.botRole, 0n);
			await settle();
			await text(
				s.general,
				s.owner,
				`ip!grantrolebtn x <@&${s.cool.id}>`,
			);
			expect(wire(mark)).toMatchSnapshot();
		});

		it("a role button stops giving the role once its sender may no longer", async () => {
			const s = setup();
			const msg = await text(
				s.general,
				s.mod,
				`ip!grantrolebtn Cool <@&${s.cool.id}>`,
			);
			const id = buttons(rowsOf(msg))[0]!.custom_id!;
			expect(t.discord.redact(id)).toMatch(
				/^#\w+#GRANTROLE\|<role:cool>\|<user:mod>$/,
			);
			const given = await click(msg, s.alice, id);
			expect(t.discord.redact(given.data.content)).toBe(
				"<:success:<id>> Given role <@&<role:cool>>. Press the button again to undo.",
			);
			s.guild.setRolePermissions(s.mods, Perm.ManageGuild);
			await settle();
			const refused = await click(msg, s.alice, id);
			expect(t.discord.redact(refused.data.content)).toBe(
				"<:failure:<id>> This button can't give <@&<role:cool>> any more: the member who posted it can no longer give that role.",
			);
			// taking the role away is refused too
			expect(s.guild.members.get(s.alice.id)!.roles).toContain(s.cool.id);
		});

		it("a role button whose sender left, or that the bot can't give, says why", async () => {
			const s = setup();
			const msg = await text(
				s.general,
				s.mod,
				`ip!grantrolebtn Cool <@&${s.cool.id}>`,
			);
			const id = buttons(rowsOf(msg))[0]!.custom_id!;
			const mark = t.discord.mark();
			s.guild.setRolePermissions(s.botRole, 0n);
			await settle();
			await click(msg, s.alice, id);
			t.discord.memberLeaves(s.guild, s.mod);
			await settle();
			await click(msg, s.alice, id);
			// a forged sender: someone who isn't a member here
			const stranger = t.discord.makeUser("stranger");
			await click(
				msg,
				s.alice,
				`#0#GRANTROLE|${s.cool.id}|${stranger.id}`,
			);
			await click(msg, s.alice, `#0#GRANTROLE|${s.cool.id}|x`);
			expect(wire(mark)).toMatchSnapshot();
			expect(
				t.discord.callsSince(mark, (c) => c.route.includes("/roles/")),
			).toEqual([]);
		});

		it("a role button's sender: Administrator, the owner, role order, forged ids", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const theirs = other.addRole("theirs");
			t.discord.deliverGuild(other);
			// admins and peer share a position: the older role (admins) is the higher
			const admins = s.guild.addRole("admins", Perm.Administrator);
			admins.position = 7;
			const peer = s.guild.addRole("peer");
			peer.position = 7;
			const low = s.guild.addRole("low");
			low.position = 6;
			const admin = t.discord.makeUser("admin");
			s.guild.addMember(admin, [admins]);
			// tell the bot the new positions
			for (const r of [admins, peer, low])
				s.guild.setRolePermissions(r, r.permissions);
			await settle();
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const mark = t.discord.mark();
			const answers: string[] = [];
			for (const [role, sender] of [
				[low, admin], // Administrator without Manage Roles of its own
				[peer, admin], // a tie on position, below by age
				[admins, admin], // the sender's own highest role
				[s.high, admin], // above the sender
				[s.high, s.owner], // the owner may, the bot can't
				[s.mods, s.mod], // the sender's own highest role
				[s.cool, s.alice], // no Manage Roles
			] as const) {
				const r = await click(
					msg,
					s.alice,
					`#0#GRANTROLE|${role.id}|${sender.id}`,
				);
				answers.push(
					`${role.name} by ${sender.username}: ${t.discord.redact(r.data.content)}`,
				);
			}
			// forged: another server's role, @everyone, a role id with no sender part
			for (const id of [
				`#0#GRANTROLE|${theirs.id}|${s.owner.id}`,
				`#0#GRANTROLE|${s.guild.id}|${s.owner.id}`,
				`#0#GRANTROLE|${s.cool.id}|${s.owner.id}|x`,
			]) {
				const r = await click(msg, s.alice, id);
				answers.push(t.discord.redact(r.data.content));
			}
			expect(answers).toMatchInlineSnapshot(`
				[
				  "low by admin: <:success:<id>> Given role <@&<role:low>>. Press the button again to undo.",
				  "peer by admin: <:success:<id>> Given role <@&<role:peer>>. Press the button again to undo.",
				  "admins by admin: <:failure:<id>> This button can't give <@&<role:admins>> any more: the member who posted it can no longer give that role.",
				  "high by admin: <:failure:<id>> This button can't give <@&<role:high>> any more: the member who posted it can no longer give that role.",
				  "high by owner: <:failure:<id>> I can't give <@&<role:high>>: I need Manage Roles, and my highest role must be above it.",
				  "mods by mod: <:failure:<id>> This button can't give <@&<role:mods>> any more: the member who posted it can no longer give that role.",
				  "cool by alice: <:failure:<id>> This button can't give <@&<role:cool>> any more: the member who posted it can no longer give that role.",
				  "<:failure:<id>> There was an error giving you the role <@&<role:theirs>>",
				  "<:failure:<id>> There was an error giving you the role <@&<guild:test guild>>",
				  "<:error:<id>> This button is no longer active.",
				]
			`);
			// one PUT per role given, no reason, nothing else
			expect(
				t.discord
					.callsSince(mark, (c) => c.route.includes("/members/"))
					.map(
						(c) =>
							`${c.method} ${t.discord.redact(c.path)} ${c.auditLogReason ?? "(no reason)"}`,
					),
			).toMatchInlineSnapshot(`
				[
				  "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)",
				  "PUT /guilds/<guild:test guild>/members/<user:alice>/roles/<role:low> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)",
				  "PUT /guilds/<guild:test guild>/members/<user:alice>/roles/<role:peer> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:owner> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:mod> (no reason)",
				  "GET /guilds/<guild:test guild>/members/<user:alice> (no reason)",
				]
			`);
		});

		it("role buttons posted before senders were stored keep working", async () => {
			const s = setup();
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const r = await click(msg, s.alice, `#0#GRANTROLE|${s.cool.id}`);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:success:<id>> Given role <@&<role:cool>>. Press the button again to undo.",
			);
		});

		it("forged role ids, and taking a role away when the bot can't", async () => {
			const s = setup();
			const other = t.discord.createGuild();
			const theirs = other.addRole("theirs");
			t.discord.deliverGuild(other);
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const mark = t.discord.mark();
			for (const id of [
				`#0#GRANTROLE|${theirs.id}`,
				`#0#GRANTROLE|${s.guild.id}`,
				`#0#GRANTROLE|${s.high.id}`,
				"#0#GRANTROLE|nope",
				"#0#GRANTROLE",
			])
				await click(msg, s.alice, id);
			s.guild.members.get(s.bob.id)!.roles.push(s.high.id);
			await click(msg, s.bob, `#0#GRANTROLE|${s.high.id}`);
			expect(wire(mark)).toMatchSnapshot();
			expect(
				t.discord
					.callsSince(mark, (c) => c.route.includes("/roles/"))
					.map((c) => t.discord.redact(c.path)),
			).toMatchSnapshot();
		});

		it("old confirmation buttons have expired", async () => {
			const s = setup();
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const mark = t.discord.mark();
			for (const id of [
				"#0#CONFIRM|0.123|destructive",
				"#1#CONFIRM|0.123|cancel",
			])
				await click(msg, s.alice, id);
			expect(wire(mark)).toMatchSnapshot();
		});

		it("a preview's role buttons say why their role can't be given; UNSUPPORTED says so", async () => {
			const s = setup();
			const msg = t.discord.userSends(s.general, s.alice, "hi");
			const mark = t.discord.mark();
			for (const id of [
				"#2#ERROR_PERMS",
				`#2#ERROR_PERMS|runner|${s.high.id}`,
				`#2#ERROR_PERMS|bot|${s.high.id}`,
				`#2#ERROR_PERMS|missing|1234567890123456`,
				// forged
				`#2#ERROR_PERMS|admin|${s.high.id}`,
				"#2#ERROR_PERMS|bot|<@&1>",
				"#3#UNSUPPORTED",
			])
				await click(msg, s.alice, id);
			expect(wire(mark)).toMatchSnapshot();
		});
	});
});
