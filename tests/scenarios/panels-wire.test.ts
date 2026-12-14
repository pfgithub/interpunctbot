// Role buttons and the old panel prompts on the wire: the slash forms, and what the role
// buttons do when pressed.
// The snapshot only changes in commits that name the change.
//
// Normalised as tests/harness/wire.ts says; also a modal's custom_id, the "… ms ago" of the
// overwrite question and its button's color, and internal error codes.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeMessage, type FakeUser } from "../harness/fake-discord";
import { wireSince } from "../harness/wire";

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
		// green if the save stored the same time it remembers, red otherwise
		if (out.label === "Overwrite") out.style = "3 or 4";
		// a modal's custom_id: an element's, with its id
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

	/** Waits 300 ms: for a command's later messages, or for the bot to apply a gateway update. */
	async function settle() {
		await new Promise((r) => setTimeout(r, 300));
	}

	async function click(msg: FakeMessage, user: FakeUser, customId: string) {
		const ix = t.discord.clickButton(msg, user, customId);
		return await t.discord.waitForInteractionResponse(ix);
	}

	const rowsOf = (msg: FakeMessage) => msg.components as unknown as Row[];
	const buttons = (rows: Row[]) => rows.flatMap((r) => r.components);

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
				  "low by admin: You have <@&<role:low>> now. Press the button again to take it off.",
				  "peer by admin: You have <@&<role:peer>> now. Press the button again to take it off.",
				  "admins by admin: <:error:0> This button can't give <@&<role:admins>> any more: the member who posted it can no longer give that role.",
				  "high by admin: <:error:0> This button can't give <@&<role:high>> any more: the member who posted it can no longer give that role.",
				  "high by owner: <:error:0> I can't give <@&<role:high>>: I need Manage Roles, and my highest role must be above it.",
				  "mods by mod: <:error:0> This button can't give <@&<role:mods>> any more: the member who posted it can no longer give that role.",
				  "cool by alice: <:error:0> This button can't give <@&<role:cool>> any more: the member who posted it can no longer give that role.",
				  "<:error:0> There was an error giving you the role <@&<role:theirs>>",
				  "<:error:0> There was an error giving you the role <@&<guild:test guild>>",
				  "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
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
