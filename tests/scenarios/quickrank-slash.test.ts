// /quickrank and /rank: the /quickrank panel (src/bot/features/quickrank/panel.ts) sets up
// ranks (a role, its names, emoji, time and what it also gives) and who may give them, with
// the checks the old `quickrank add …` and `quickrank set role` commands made; /rank gives
// them. Giving ranks by text and by reaction is in quickrank.test.ts.

import { afterEach, describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import type { FakeUser } from "../../sim/fake-discord";
import { FlowSession } from "../../sim/flow/runner";
import { messageTranscript } from "../../sim/flow/view";
import type { Step, World } from "../../sim/flow/format";
import { stringOption } from "../harness/slash-options";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { layoutText } from "../harness/layout";

const userOpt = (name: string, value: string) => ({ type: 6, name, value });

/** Roles are listed lowest first: Mod (Manage Server and Manage Roles) is below the ranks. */
const WORLD: World = {
	botRoleOnTop: true,
	roles: [
		{ name: "Mod", permissions: ["ManageGuild", "ManageRoles"] },
		{ name: "Managers", permissions: ["ManageGuild"] },
		{ name: "SUB-20" },
		{ name: "SUB-15" },
		{ name: "SUB-10" },
		{ name: "Verifiers" },
		{ name: "Booster" },
	],
	channels: [{ name: "general" }],
	users: [
		{ name: "owner", owner: true },
		{ name: "mod", roles: ["Mod"] },
		{ name: "manager", roles: ["Managers"] },
		{ name: "member" },
	],
	emojis: ["sub10", "sub15"],
};

describe("/quickrank and /rank", () => {
	const t = useBot();

	afterEach(() => {
		// FlowSession stores interaction replies as messages; the other tests in this file
		// make their own servers, so it does no harm, but leave the fake as it was
		t.discord.storeInteractionReplies = false;
	});

	async function open(world: World = WORLD) {
		const session = new FlowSession(t.discord, world);
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (as: string, s: Step) => {
			const r = await session.run({ as, in: "general", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		/** the newest message `as` sees, as the demo's transcript shows it */
		const text = (as: string) =>
			t.discord.redact(
				messageTranscript(
					session.view(
						session
							.messagesFor(
								session.channel("general"),
								session.user(as),
							)
							.at(-1)!,
					),
					session.names(),
				),
			);
		const stored = async () => {
			const rows = await t.bot.query<{ quickrank: string }>(
				"select quickrank from guilds where id = ?",
				[session.guild.id],
			);
			return rows[0]?.quickrank == null
				? undefined
				: t.discord.redact(JSON.stringify(dbJson(rows[0].quickrank)));
		};
		/** the panel as `as` sees it now (a warning may have come after it) */
		const page = (as: string) =>
			t.discord.redact(
				session
					.messagesFor(session.channel("general"), session.user(as))
					.map((m) =>
						messageTranscript(session.view(m), session.names()),
					)
					.filter((m) => m.includes("used /quickrank"))
					.at(-1)!,
			);
		/** what the form `as` has open is filled with */
		const filled = (as: string) =>
			session.modals
				.get(as)!
				.data.components.map((c) => c.component?.value);
		return { session, step, text, stored, page, filled };
	}

	/** The owner adds a rank for `role` named `name` on the panel (opened already). */
	async function addRank(
		step: (as: string, s: Step) => Promise<void>,
		role: string,
		name: string,
	) {
		await step("owner", { click: "Add a rank" });
		await step("owner", { select: [role], placeholder: "Choose a role" });
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: name } });
		await step("owner", { click: "Add the rank" });
	}

	it("registers /quickrank with no options: it's the panel", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "quickrank",
		);
		expect(posted?.body.options ?? []).toEqual([]);
	});

	it("Add a rank: its role, what it also gives, emoji, time and names, then its card", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		expect(text("owner")).toContain("No ranks yet");
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		await step("owner", {
			select: ["SUB-15", "SUB-20"],
			placeholder: "Nothing else",
		});
		await step("owner", { select: [":sub10:"], placeholder: "No emoji" });
		await step("owner", {
			select: ["Under 10 minutes"],
			placeholder: "No time",
		});
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: "sub-10\nGold Pot" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /quickrank):
			  ## New rank
			  **Role**
			  -# The role this rank gives.
			  **Also gives**
			  -# Lower ranks that come with it: SUB-10 also gives SUB-15 and SUB-20.
			  **Emoji**
			  -# React with it on a member's message, then click ✅.
			  **Time**
			  -# For timed ranks: a time under this gives the rank.
			  **Names** · \`sub-10\`, \`Gold Pot\`
			  -# Moderators type one after /rank to give the rank.
			  This rank gives @SUB-10, and with it @SUB-15 and @SUB-20.
			  Moderators give it from the member's message (**Apps** → **Give rank**), by reacting with :sub10:, with /rank and \`sub-10\` and \`Gold Pot\`, and for a time under 10 minutes.
			  **Add many ranks at once**
			  -# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.
			  [‹ Cancel]
			  ⟨select: Choose a role⟩
			  ⟨select: Nothing else⟩
			  ⟨select: No emoji⟩
			  ⟨select: No time⟩
			  [Change]
			  [Add the rank]
			  ⟨select: Choose roles⟩"
		`);
		// nothing is stored before Add the rank
		expect(await stored()).toBeUndefined();
		await step("owner", { click: "Add the rank" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /quickrank):
			  ## ⭐ Quickrank
			  -# 1 rank
			  @SUB-10 · :sub10: · \`sub-10\` · \`Gold Pot\` · under 10 minutes
			  -# Also gives @SUB-15 and @SUB-20
			  **Who can give ranks**
			  -# Members with Manage Roles can give the ranks below their highest role. Members with one of these roles can give every rank.
			  -# To give a rank, react to the member's message with its emoji, then ✅. Or right-click (or long-press) the message → **Apps** → **Give rank** → the rank. Or use /rank.
			  [‹ All settings] [➕ Add a rank]
			  [Edit]
			  ⟨select: Only members with Manage Roles⟩"
		`);
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{"sub-10":{"name":"sub-10","role":"<role:SUB-10>"},"gold pot":{"name":"Gold Pot","role":"<role:SUB-10>"}},"byTime":[{"ms":600000,"when":"under","role":"<role:SUB-10>"}],"byEmoji":{"<emoji:sub10>":"<role:SUB-10>"},"alsoGives":{"<role:SUB-10>":["<role:SUB-15>","<role:SUB-20>"]},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("Custom… time: a time it can't read is kept on the page, and the rank can't be added until it's fixed", async () => {
		const { step, text, stored, page, filled } = await open();
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		await step("owner", { select: ["Custom…"], placeholder: "No time" });
		await step("owner", { submit: { Under: "soon" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`soon\` isn't a time. Try something like \`7m 30s\` or \`1h\`.
			  -# What you typed is kept on the page. Change it there before you save the rank."
		`);
		expect(page("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /quickrank):
			  ## New rank
			  **Role**
			  -# The role this rank gives.
			  **Also gives**
			  -# Lower ranks that come with it: SUB-10 also gives SUB-15 and SUB-20.
			  **Emoji**
			  -# React with it on a member's message, then click ✅.
			  **Time**
			  -# For timed ranks: a time under this gives the rank.
			  ⚠️ \`soon\` isn't a time. Try something like \`7m 30s\` or \`1h\`.
			  **Names** · none
			  -# Moderators type one after /rank to give the rank.
			  This rank gives @SUB-10.
			  Moderators give it from the member's message (**Apps** → **Give rank**).
			  **Add many ranks at once**
			  -# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.
			  [‹ Cancel]
			  ⟨select: Choose a role⟩
			  ⟨select: Nothing else⟩
			  ⟨select: No emoji⟩
			  ⟨select: No time⟩
			  [Change]
			  [Add the rank]
			  ⟨select: Choose roles⟩"
		`);
		await step("owner", { click: "Add the rank" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`soon\` isn't a time. Try something like \`7m 30s\` or \`1h\`."
		`);
		expect(await stored()).toBeUndefined();
		await step("owner", { select: ["Custom…"], placeholder: "No time" });
		expect(filled("owner")).toEqual(["soon"]);
		await step("owner", { submit: { Under: "7m 30s" } });
		expect(page("owner")).not.toContain("⚠️");
		await step("owner", { click: "Add the rank" });
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{},"byTime":[{"ms":450000,"when":"under","role":"<role:SUB-10>"}],"byEmoji":{},"alsoGives":{},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("Edit changes a rank; Delete this rank takes away every way to give it", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("owner", { click: "Edit" });
		await step("owner", { select: [":sub10:"], placeholder: "No emoji" });
		await step("owner", {
			select: ["Under 10 minutes"],
			placeholder: "No time",
		});
		await step("owner", { click: "Save changes" });
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{"sub-10":{"name":"sub-10","role":"<role:SUB-10>"}},"byTime":[{"ms":600000,"when":"under","role":"<role:SUB-10>"}],"byEmoji":{"<emoji:sub10>":"<role:SUB-10>"},"alsoGives":{},"managerRoles":[]}"`,
		);
		await step("owner", { click: "Edit" });
		await step("owner", { click: "Delete this rank" });
		expect(text("owner")).toContain("No ranks yet");
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{},"byTime":[],"byEmoji":{},"alsoGives":{},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("Edit on a rank deleted elsewhere meanwhile says so", async () => {
		const { step, text } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("mod", { slash: "quickrank" });
		await step("mod", { click: "Edit" });
		await step("mod", { click: "Delete this rank" });
		await step("owner", { click: "Edit" });
		expect(text("owner")).toBe(
			"inter·punct (only owner, owner used a component):\n" +
				"  :warning: That rank was deleted already.",
		);
	}, 60_000);

	it("a rank with only its role (given from the member's message) is kept", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		expect(text("owner")).toContain(
			"Moderators give it from the member's message",
		);
		await step("owner", { click: "Add the rank" });
		expect(text("owner")).toContain("1 rank");
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{},"byTime":[],"byEmoji":{},"alsoGives":{"<role:SUB-10>":[]},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("a role or an emoji another rank has is refused; another rank's name is kept with a warning", async () => {
		const { step, text } = await open();
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		await step("owner", { select: [":sub10:"], placeholder: "No emoji" });
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: "sub-10" } });
		await step("owner", { click: "Add the rank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		// a rank already: its own page opens instead
		expect(text("owner")).toContain("## Change @SUB-10");
		await step("owner", { click: "‹ Cancel" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-15"],
			placeholder: "Choose a role",
		});
		await step("owner", { select: [":sub10:"], placeholder: "No emoji" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: :sub10: gives @SUB-10 already. Choose another emoji."
		`);
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: "SUB-10" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`SUB-10\` is another rank's name already. Choose another.
			  -# What you typed is kept on the page. Change it there before you save the rank."
		`);
		await step("owner", { click: "Add the rank" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`SUB-10\` is another rank's name already. Choose another."
		`);
	}, 60_000);

	it("names with a comma or that the bot can't store are kept on the page, and the rank can't be added until they're changed", async () => {
		const { step, text, stored, page, filled } = await open();
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: "sub-10\na, b\n__proto__" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`a, b\` can't be a name because names can't have commas.
			  \`__proto__\` can't be a name. Choose another.
			  -# What you typed is kept on the page. Change it there before you save the rank."
		`);
		expect(page("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /quickrank):
			  ## New rank
			  **Role**
			  -# The role this rank gives.
			  **Also gives**
			  -# Lower ranks that come with it: SUB-10 also gives SUB-15 and SUB-20.
			  **Emoji**
			  -# React with it on a member's message, then click ✅.
			  **Time**
			  -# For timed ranks: a time under this gives the rank.
			  **Names** · \`sub-10\`, \`a, b\`, \`__proto__\`
			  -# Moderators type one after /rank to give the rank.
			  ⚠️ \`a, b\` can't be a name because names can't have commas.
			  ⚠️ \`__proto__\` can't be a name. Choose another.
			  This rank gives @SUB-10.
			  Moderators give it from the member's message (**Apps** → **Give rank**) and with /rank and \`sub-10\`, \`a, b\`, and \`__proto__\`.
			  **Add many ranks at once**
			  -# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.
			  [‹ Cancel]
			  ⟨select: Choose a role⟩
			  ⟨select: Nothing else⟩
			  ⟨select: No emoji⟩
			  ⟨select: No time⟩
			  [Change]
			  [Add the rank]
			  ⟨select: Choose roles⟩"
		`);
		await step("owner", { click: "Add the rank" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`a, b\` can't be a name because names can't have commas.
			  \`__proto__\` can't be a name. Choose another."
		`);
		expect(await stored()).toBeUndefined();
		await step("owner", { click: "Change" });
		expect(filled("owner")).toEqual(["sub-10\na, b\n__proto__"]);
		await step("owner", { submit: { Names: "sub-10\nab" } });
		await step("owner", { click: "Add the rank" });
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{"sub-10":{"name":"sub-10","role":"<role:SUB-10>"},"ab":{"name":"ab","role":"<role:SUB-10>"}},"byTime":[],"byEmoji":{},"alsoGives":{},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("@everyone, an integration's role and roles the presser can't give are refused", async () => {
		const { session, step, text, stored } = await open();
		// an integration's role (the fake's world has none): Discord says so in a role update
		const booster = session.role("Booster");
		session.guild.updateRole(booster, { managed: true });
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			// a role select's @everyone: its id is the server's
			select: [session.guild.id],
			placeholder: "Choose a role",
		});
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: @everyone can't be a rank."
		`);
		await step("owner", {
			select: ["Booster"],
			placeholder: "Choose a role",
		});
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: @Booster belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it."
		`);
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		await step("owner", {
			select: ["Booster"],
			placeholder: "Nothing else",
		});
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: @Booster belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it."
		`);
		// Manage Server without Manage Roles
		await step("manager", { slash: "quickrank" });
		await step("manager", { click: "Add a rank" });
		await step("manager", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		expect(text("manager")).toMatchInlineSnapshot(`
			"inter·punct (only manager, manager used a component):
			  :warning: You need the **Manage Roles** permission to set up ranks."
		`);
		// Manage Roles, with a highest role below the rank's
		await step("mod", { slash: "quickrank" });
		await step("mod", { click: "Add a rank" });
		await step("mod", { select: ["SUB-10"], placeholder: "Choose a role" });
		expect(text("mod")).toMatchInlineSnapshot(`
			"inter·punct (only mod, mod used a component):
			  :warning: You can't give @SUB-10 because it isn't below your highest role."
		`);
		expect(await stored()).toBeUndefined();
	}, 60_000);

	it("a rank the bot can't give: its card says why", async () => {
		const { step, text } = await open({ ...WORLD, botRoleOnTop: false });
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /quickrank):
			  ## ⭐ Quickrank
			  -# 1 rank
			  @SUB-10 · \`sub-10\`
			  ⚠️ inter·punct can't give @SUB-10 because it isn't below inter·punct's highest role. Drag inter·punct's role above it in Server Settings → Roles.
			  **Who can give ranks**
			  -# Members with Manage Roles can give the ranks below their highest role. Members with one of these roles can give every rank.
			  -# To give a rank, react to the member's message with its emoji, then ✅. Or right-click (or long-press) the message → **Apps** → **Give rank** → the rank. Or use /rank.
			  [‹ All settings] [➕ Add a rank]
			  [Edit]
			  ⟨select: Only members with Manage Roles⟩"
		`);
	}, 60_000);

	it("Who can give ranks: the quickrank roles are set and cleared on the panel", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("owner", {
			select: ["Verifiers", "Booster"],
			placeholder: "Only members with Manage Roles",
		});
		expect(await stored()).toContain(
			'"managerRoles":["<role:Verifiers>","<role:Booster>"]',
		);
		await step("owner", {
			select: ["Verifiers"],
			placeholder: "Only members with Manage Roles",
		});
		expect(await stored()).toContain('"managerRoles":["<role:Verifiers>"]');
		// whoever sets it must be able to give every rank: mod's highest role is below SUB-10
		await step("mod", { slash: "quickrank" });
		await step("mod", {
			select: ["Mod"],
			placeholder: "Only members with Manage Roles",
		});
		expect(text("mod")).toMatchInlineSnapshot(`
			"inter·punct (only mod, mod used a component):
			  :warning: You can't give @SUB-10 because it isn't below your highest role."
		`);
		expect(await stored()).toContain('"managerRoles":["<role:Verifiers>"]');
		await step("owner", { slash: "quickrank" });
		await step("owner", {
			select: [],
			placeholder: "Only members with Manage Roles",
		});
		expect(await stored()).toContain('"managerRoles":[]');
	}, 60_000);

	it("Who can give ranks checks the stored ranks, not the panel's last render", async () => {
		const { step, text, stored } = await open();
		// mod's panel, from before the owner adds a rank mod can't give
		await step("mod", { slash: "quickrank" });
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("mod", {
			select: ["Mod"],
			placeholder: "Only members with Manage Roles",
		});
		expect(text("mod")).toMatchInlineSnapshot(`
			"inter·punct (only mod, mod used a component):
			  :warning: You can't give @SUB-10 because it isn't below your highest role."
		`);
		expect(await stored()).not.toContain("<role:Mod>");
	}, 60_000);

	it("Add many ranks at once: each role named after itself, with the emoji of its name", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-20", "sub-20");
		// with ranks already, Add many is on the new rank's page
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10", "SUB-15", "SUB-20"],
			placeholder: "Choose roles",
		});
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  @SUB-20 is a rank already."
		`);
		expect(await stored()).toMatchInlineSnapshot(
			`"{"byName":{"sub-20":{"name":"sub-20","role":"<role:SUB-20>"},"sub-10":{"name":"SUB-10","role":"<role:SUB-10>"},"sub-15":{"name":"SUB-15","role":"<role:SUB-15>"}},"byTime":[],"byEmoji":{"<emoji:sub10>":"<role:SUB-10>","<emoji:sub15>":"<role:SUB-15>"},"alsoGives":{},"managerRoles":[]}"`,
		);
	}, 60_000);

	it("30 ranks: the list pages at 5, jumps to a rank, and keeps its page through Edit and Delete", async () => {
		const names = Array.from(
			{ length: 30 },
			(_, i) => `R${String(i + 1).padStart(2, "0")}`,
		);
		const { step, text, stored } = await open({
			...WORLD,
			roles: [...WORLD.roles!, ...names.map((name) => ({ name }))],
		});
		await step("owner", { slash: "quickrank" });
		// the empty panel: Add many beside Add a rank
		await step("owner", {
			select: names.slice(0, 25),
			placeholder: "Choose roles",
		});
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: names.slice(25),
			placeholder: "Choose roles",
		});
		expect(await stored()).toContain('"r30":');
		// opened again with 30 ranks: the first page of 6
		await step("owner", { slash: "quickrank" });
		const first = text("owner");
		expect(first).toContain("-# 30 ranks");
		expect(first).toContain("[Page 1 of 6]");
		expect(first.match(/\[Edit\]/g)).toHaveLength(5);
		expect(first).toContain("⟨select: Jump to a rank⟩");
		await step("owner", { click: "Next" });
		expect(text("owner")).toContain("[Page 2 of 6]");
		// past 25 ranks, the menu lists pages
		await step("owner", {
			select: ["Page 3"],
			placeholder: "Jump to a rank",
		});
		const third = text("owner");
		expect(third).toContain("[Page 3 of 6]");
		// highest first: page 3 is R20 to R16
		expect(third).toContain("@R18 · `R18`");
		// Edit the third rank on page 3 (after All settings and Add a rank), save it: back on page 3
		await step("owner", { click: 3 + 2 });
		expect(text("owner")).toContain("## Change @R18");
		await step("owner", { click: "Change" });
		await step("owner", { submit: { Names: "R18\neighteen" } });
		await step("owner", { click: "Save changes" });
		const saved = text("owner");
		expect(saved).toContain("[Page 3 of 6]");
		expect(saved).toContain("@R18 · `R18` · `eighteen`");
		// Delete it: still page 3, with Undo
		await step("owner", { click: 3 + 2 });
		await step("owner", { click: "Delete this rank" });
		const deleted = text("owner");
		expect(deleted).toContain("[Page 3 of 6]");
		expect(deleted).toContain("-# 29 ranks");
		expect(deleted).toContain("Deleted the rank for @R18.");
		await step("owner", { click: "Undo" });
		expect(text("owner")).toContain("-# 30 ranks");
	}, 120_000);

	it("Type an emoji…: a unicode emoji, or a server emoji the menu has no room for", async () => {
		const many = Array.from(
			{ length: 30 },
			(_, i) => `e${String(i + 1).padStart(2, "0")}`,
		);
		const { step, text, stored, page, session } = await open({
			...WORLD,
			emojis: many,
		});
		await step("owner", { slash: "quickrank" });
		await step("owner", { click: "Add a rank" });
		await step("owner", {
			select: ["SUB-10"],
			placeholder: "Choose a role",
		});
		const menu = (as: string) =>
			session
				.view(
					session
						.messagesFor(
							session.channel("general"),
							session.user(as),
						)
						.filter((m) => m.interaction_metadata)
						.at(-1)!,
				)
				.components.flatMap(function all(c: any): any[] {
					return [c, ...(c.components ?? []).flatMap(all)];
				})
				.find((c: any) => c.placeholder === "No emoji");
		const options = menu("owner").options as {
			label: string;
			description?: string;
		}[];
		// No emoji, the first 23 of the server's 30, and the option to type one
		expect(options.length).toBe(25);
		expect(options.at(-1)).toMatchObject({
			label: "Type an emoji…",
			description: "7 more of this server's aren't listed. Type one",
		});
		await step("owner", {
			select: ["Type an emoji…"],
			placeholder: "No emoji",
		});
		await step("owner", { submit: { Emoji: ":e30:" } });
		expect(text("owner")).toContain("by reacting with :e30:.");
		// the emoji the menu didn't list is shown as chosen in it
		expect(menu("owner").options.find((o: any) => o.default)).toMatchObject(
			{ label: ":e30:" },
		);
		await step("owner", {
			select: ["Type an emoji…"],
			placeholder: "No emoji",
		});
		await step("owner", { submit: { Emoji: "✅" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: ✅ can't be a rank's emoji: it's the one you click to confirm a ranking.
			  [Keep editing]"
		`);
		await step("owner", {
			select: ["Type an emoji…"],
			placeholder: "No emoji",
		});
		await step("owner", { submit: { Emoji: "nope" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`nope\` isn't an emoji or the name of one of this server's emojis.
			  [Keep editing]"
		`);
		await step("owner", {
			select: ["Type an emoji…"],
			placeholder: "No emoji",
		});
		await step("owner", { submit: { Emoji: "<:other:123456789>" } });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`:other:\` isn't one of this server's emojis. inter·punct can only use this server's own, or emojis like 🏆.
			  [Keep editing]"
		`);
		await step("owner", {
			select: ["Type an emoji…"],
			placeholder: "No emoji",
		});
		await step("owner", { submit: { Emoji: "🏆" } });
		await step("owner", { click: "Add the rank" });
		expect(page("owner")).toContain("@SUB-10 · 🏆");
		expect(await stored()).toContain('"byEmoji":{"🏆":"<role:SUB-10>"}');
	}, 60_000);

	it("Delete this rank: deleted at once, and Undo puts it back as it was", async () => {
		const { step, text, stored } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("owner", { click: "Edit" });
		await step("owner", { select: [":sub10:"], placeholder: "No emoji" });
		await step("owner", { click: "Save changes" });
		const before = await stored();
		await step("owner", { click: "Edit" });
		await step("owner", { click: "Delete this rank" });
		expect(text("owner")).toContain("No ranks yet");
		expect(text("owner")).toContain("Deleted the rank for @SUB-10.");
		expect(text("owner")).toContain("[↩️ Undo]");
		expect(await stored()).toContain('"byName":{}');
		await step("owner", { click: "Undo" });
		expect(text("owner")).toContain("@SUB-10 · :sub10: · `sub-10`");
		expect(text("owner")).not.toContain("Undo");
		expect(await stored()).toBe(before);
	}, 60_000);

	it("Delete this rank, then Undo after another rank took its name: says so, and nothing is put back", async () => {
		const { step, text, stored, session } = await open();
		await step("owner", { slash: "quickrank" });
		await addRank(step, "SUB-10", "sub-10");
		await step("owner", { click: "Edit" });
		await step("owner", { click: "Delete this rank" });
		// another panel adds a rank named sub-10 meanwhile
		const sub20 = session.roles.get("SUB-20")!.id;
		await t.bot.query("update guilds set quickrank = ? where id = ?", [
			JSON.stringify({
				byName: { "sub-10": { name: "sub-10", role: sub20 } },
				byTime: [],
				byEmoji: {},
				alsoGives: {},
			}),
			session.guild.id,
		]);
		await step("owner", { click: "Undo" });
		expect(text("owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: \`sub-10\` is another rank's name already. Choose another."
		`);
		expect(await stored()).not.toContain("<role:SUB-10>");
	}, 60_000);

	it("/quickrank needs Manage Server", async () => {
		const { step, text } = await open();
		await step("member", { slash: "quickrank" });
		expect(text("member")).toMatchInlineSnapshot(`
			"inter·punct (only member, member used /quickrank):
			  :error: You need the **Manage Server** permission to use /quickrank."
		`);
		await step("member", { send: "ip!quickrank" });
		expect(text("member")).toMatchInlineSnapshot(`
			"inter·punct:
			  :error: You need the **Manage Server** permission to use \`ip!quickrank\`."
		`);
	}, 60_000);

	describe("/rank", () => {
		async function run(
			session: FlowSession,
			user: FakeUser,
			options: unknown[],
		): Promise<string> {
			const ix = t.discord.slashCommand(
				session.channel("general"),
				user,
				"rank",
				options,
			);
			const r = await t.discord.waitForInteractionResponse(ix);
			return t.discord.redact(
				`[${r.type}${r.data?.flags ? " flags " + r.data.flags : ""}] ` +
					(r.data ? layoutText(r.data) : "") +
					(r.data?.allowed_mentions
						? " | pings " + JSON.stringify(r.data.allowed_mentions)
						: ""),
			);
		}

		it("/rank gives the roles and announces it", async () => {
			const { session, step } = await open();
			await step("owner", { slash: "quickrank" });
			await addRank(step, "SUB-10", "sub-10");
			const member = session.user("member");
			const start = t.discord.mark();
			// the announcement in the channel, then privately what was given, with Undo
			expect(
				await run(session, session.user("owner"), [
					userOpt("who", member.id),
					stringOption("ranks", "sub-10"),
				]),
			).toMatchInlineSnapshot(
				`
				"[4 flags 32832] Gave <@<user:member>> <@&<role:SUB-10>>.
				-# Posted it in the channel.
				[↩️ Undo] | pings {"parse":[],"users":[],"roles":[]}"
			`,
			);
			const announce = await t.discord.waitForBotMessage(
				session.channel("general"),
				{ after: start },
			);
			expect(
				t.discord.redact(
					announce.body.content +
						" | pings " +
						JSON.stringify(announce.body.allowed_mentions),
				),
			).toMatchInlineSnapshot(
				`"<@<user:member>> got <@&<role:SUB-10>>, from <@<user:owner>>. | pings {"parse":[],"users":["<user:member>"],"roles":[]}"`,
			);
			const put = t.discord.callsSince(
				start,
				(c) => c.route === ROUTES.putRole,
			);
			expect(put).toHaveLength(1);
			expect(
				t.discord.redact(String(put[0]!.auditLogReason)),
			).toMatchInlineSnapshot(`"Given by owner (<user:owner>)"`);
			expect(session.guild.members.get(member.id)!.roles).toEqual([
				session.role("SUB-10").id,
			]);
		}, 60_000);

		it("/rank: a role Discord refuses is named, with why, beside the ones given", async () => {
			const { session, step } = await open();
			await step("owner", { slash: "quickrank" });
			await addRank(step, "SUB-10", "gold");
			await addRank(step, "SUB-15", "silver");
			// Discord has SUB-15 above the bot; the bot's cache hasn't heard, so its checks pass
			session.role("SUB-15").position = 200;
			const member = session.user("member");
			expect(
				await run(session, session.user("owner"), [
					userOpt("who", member.id),
					stringOption("ranks", "gold, silver"),
				]),
			).toMatchInlineSnapshot(`
				"[4 flags 32832] Gave <@<user:member>> <@&<role:SUB-10>>.
				-# Posted it in the channel.
				Discord didn't let inter·punct give <@&<role:SUB-15>>. Move inter·punct's role above it and check it has the **Manage Roles** permission, then give the rank again.
				[↩️ Undo] | pings {"parse":[],"users":[],"roles":[]}"
			`);
			expect(session.guild.members.get(member.id)!.roles).toEqual([
				session.role("SUB-10").id,
			]);
		}, 60_000);

		it("/rank: someone without Manage Roles, and a name that isn't a rank", async () => {
			const { session, step } = await open();
			await step("owner", { slash: "quickrank" });
			await addRank(step, "SUB-10", "sub-10");
			const replies = [
				await run(session, session.user("member"), [
					userOpt("who", session.user("owner").id),
					stringOption("ranks", "sub-10"),
				]),
				await run(session, session.user("owner"), [
					userOpt("who", session.user("member").id),
					stringOption("ranks", "nonsense"),
				]),
			];
			expect(replies).toMatchInlineSnapshot(`
				[
				  "[4 flags 64] <:error:0> You need the **Manage Roles** permission or a quickrank role to give ranks. | pings {"parse":[],"users":[],"roles":[]}",
				  "[4 flags 64] <:error:0> There's no rank by that name. See the rank names in </quickrank:<id>>.
				-# [More info](<https://interpunct.info/errors/quickrank/invalid-role>) | pings {"parse":[],"users":[],"roles":[]}",
				]
			`);
		}, 60_000);
	});
});
