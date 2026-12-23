// Role buttons on the wire: the slash forms, and what the role buttons do when pressed.
// The snapshot only changes in commits that name the change.
//
// Normalised as tests/harness/wire.ts says; also a modal's custom_id, the "… ms ago" of the
// overwrite question and its button's color, and internal error codes.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { pressComponent } from "../harness/conversation";
import { Perm, type FakeMessage, type FakeUser } from "../../sim/fake-discord";
import { useCompactSnapshots, wireSince } from "../harness/wire";

// one line per component: reviewable wire snapshots (harness/wire.ts compactJson)
useCompactSnapshots();

describe("panels on the wire", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const botRole = guild.botRole;
		botRole.position = 10;
		const cool = guild.addRole("cool");
		const high = guild.addRole("high");
		high.position = 20;
		const mods = guild.addRole("mods", Perm.ManageGuild | Perm.ManageRoles);
		mods.position = 5;
		const managers = guild.addRole("managers", Perm.ManageGuild);
		const alice = t.discord.createUser("alice");
		const bob = t.discord.createUser("bob");
		const mod = t.discord.createUser("mod");
		const manager = t.discord.createUser("manager");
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

	/** Waits until the bot has handled every gateway update the test sent (role and member changes). */
	async function settle() {
		await t.discord.eventsHandled();
	}

	const click = (msg: FakeMessage, user: FakeUser, customId: string) =>
		pressComponent(t.discord, msg, user, customId);

	describe("slash forms", () => {
		it("/rolebuttons for the owner and for a member; /button and /give (gone)", async () => {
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
			await run(s.owner, "rolebuttons", []);
			await run(s.alice, "rolebuttons", []);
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
			await run(s.owner, "give", [
				{
					type: 1,
					name: "role",
					options: [{ type: 8, name: "role", value: s.cool.id }],
				},
			]);
			expect(wire(mark)).toMatchSnapshot();
		});
	});

	describe("role buttons", () => {
		it("a role button stops giving the role once its sender may no longer", async () => {
			const s = setup();
			// a role button mod posted with /panel
			const id = `#0#GRANTROLE|${s.cool.id}|${s.mod.id}`;
			const msg = t.discord.botMessageWith(s.general, [id]);
			const given = await click(msg, s.alice, id);
			expect(t.discord.redact(given.data.content)).toBe(
				"You have <@&<role:cool>> now. Press the button again to take it off.",
			);
			s.guild.setRolePermissions(s.mods, Perm.ManageGuild);
			await settle();
			const refused = await click(msg, s.alice, id);
			expect(t.discord.redact(refused.data.content)).toBe(
				"<:error:0> This button can't give <@&<role:cool>> anymore, because the member who posted it can no longer give that role.",
			);
			// taking the role away is refused too
			expect(s.guild.members.get(s.alice.id)!.roles).toContain(s.cool.id);
		});

		it("a role button whose sender left, or that the bot can't give, says why", async () => {
			const s = setup();
			// a role button mod posted with /panel
			const id = `#0#GRANTROLE|${s.cool.id}|${s.mod.id}`;
			const msg = t.discord.botMessageWith(s.general, [id]);
			const mark = t.discord.mark();
			s.guild.setRolePermissions(s.botRole, 0n);
			await settle();
			await click(msg, s.alice, id);
			t.discord.memberLeaves(s.guild, s.mod);
			await settle();
			await click(msg, s.alice, id);
			expect(wire(mark)).toMatchSnapshot();
			expect(
				t.discord.callsSince(mark, (c) => c.route.includes("/roles/")),
			).toEqual([]);
		});

		it("a role button's sender: Administrator, the owner, role order", async () => {
			const s = setup();
			// admins and peer share a position: the older role (admins) is the higher
			const admins = s.guild.addRole("admins", Perm.Administrator);
			admins.position = 7;
			const peer = s.guild.addRole("peer");
			peer.position = 7;
			const low = s.guild.addRole("low");
			low.position = 6;
			const admin = t.discord.createUser("admin");
			s.guild.addMember(admin, [admins]);
			// tell the bot the new positions
			for (const r of [admins, peer, low])
				s.guild.setRolePermissions(r, r.permissions);
			await settle();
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
				// a button the sender posted
				const id = `#0#GRANTROLE|${role.id}|${sender.id}`;
				const r = await click(
					t.discord.botMessageWith(s.general, [id]),
					s.alice,
					id,
				);
				answers.push(
					`${role.name} by ${sender.username}: ${t.discord.redact(r.data.content)}`,
				);
			}
			expect(answers).toMatchInlineSnapshot(`
				- "low by admin: You have <@&<role:low>> now. Press the button again to take it off."
				- "peer by admin: You have <@&<role:peer>> now. Press the button again to take it off."
				- "admins by admin: <:error:0> This button can't give <@&<role:admins>> anymore, because the member who posted it can no longer give that role."
				- "high by admin: <:error:0> This button can't give <@&<role:high>> anymore, because the member who posted it can no longer give that role."
				- "high by owner: <:error:0> inter·punct can't give <@&<role:high>>. It needs **Manage Roles**, and its highest role must be above that role."
				- "mods by mod: <:error:0> This button can't give <@&<role:mods>> anymore, because the member who posted it can no longer give that role."
				- "cool by alice: <:error:0> This button can't give <@&<role:cool>> anymore, because the member who posted it can no longer give that role."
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
				- "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)"
				- "PUT /guilds/<guild:test guild>/members/<user:alice>/roles/<role:low> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)"
				- "PUT /guilds/<guild:test guild>/members/<user:alice>/roles/<role:peer> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:admin> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:owner> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:mod> (no reason)"
				- "GET /guilds/<guild:test guild>/members/<user:alice> (no reason)"
			`);
		});

		it("role buttons posted before senders were stored keep working", async () => {
			const s = setup();
			const id = `#0#GRANTROLE|${s.cool.id}`;
			const r = await click(
				t.discord.botMessageWith(s.general, [id]),
				s.alice,
				id,
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"You have <@&<role:cool>> now. Press the button again to take it off.",
			);
		});

		it("giving and taking away a role the bot can't give", async () => {
			const s = setup();
			// a role button posted before senders were stored, for a role above the bot's
			const id = `#0#GRANTROLE|${s.high.id}`;
			const msg = t.discord.botMessageWith(s.general, [id]);
			const mark = t.discord.mark();
			await click(msg, s.alice, id);
			s.guild.members.get(s.bob.id)!.roles.push(s.high.id);
			await click(msg, s.bob, id);
			expect(wire(mark)).toMatchSnapshot();
			expect(
				t.discord
					.callsSince(mark, (c) => c.route.includes("/roles/"))
					.map((c) => t.discord.redact(c.path)),
			).toMatchSnapshot();
		});

		it("old confirmation buttons have expired", async () => {
			const s = setup();
			const ids = [
				"#0#CONFIRM|0.123|destructive",
				"#1#CONFIRM|0.123|cancel",
			];
			// as the user sees it: the first press changes the message
			const msg = t.discord.olderRender(
				t.discord.botMessageWith(s.general, ids),
			);
			const mark = t.discord.mark();
			for (const id of ids) await click(msg, s.alice, id);
			expect(wire(mark)).toMatchSnapshot();
		});

		it("a role button of a preview posted before it named the problem says it can't give its role", async () => {
			const s = setup();
			const id = "#0#ERROR_PERMS";
			const r = await click(
				t.discord.botMessageWith(s.general, [id]),
				s.alice,
				id,
			);
			expect(t.discord.redact(r.data.content)).toBe(
				"<:error:0> This button can't give its role here. The role doesn't exist, or you or inter·punct can't give it.",
			);
		});

		it("a preview's role buttons say why their role can't be given; UNSUPPORTED says so", async () => {
			const s = setup();
			const ids = [
				`#0#ERROR_PERMS|runner|${s.high.id}`,
				`#1#ERROR_PERMS|bot|${s.high.id}`,
				`#2#ERROR_PERMS|missing|1234567890123456`,
				"#3#UNSUPPORTED",
			];
			const msg = t.discord.botMessageWith(s.general, ids);
			const mark = t.discord.mark();
			for (const id of ids) await click(msg, s.alice, id);
			expect(wire(mark)).toMatchSnapshot();
		});
	});
});
