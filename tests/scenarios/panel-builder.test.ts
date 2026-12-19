// The /panel builder (src/bot/features/panels/builder.ts): a role button takes the server
// emoji named like its role, and a button's emoji menu lists the server's; what it says
// under the preview, its forms and what's wrong in them, saved panels, the roles a member
// may put on a button, and Apps → interpunct → Edit buttons.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { lastMessage, panelSession, play } from "../harness/features/panels";
import { FlowSession } from "../../sim/flow/runner";
import {
	allComponents,
	messageTranscript,
	type Component,
} from "../../sim/flow/view";
import type { Step, World } from "../../sim/flow/format";
import { Perm, type FakeGuild } from "../../sim/fake-discord";
import { designCode } from "../../src/bot/framework";

const WORLD: World = {
	botRoleOnTop: true,
	roles: [{ name: "Cool" }],
	channels: [{ name: "general" }],
	users: [{ name: "owner", owner: true }],
	emojis: ["cool", "wave"],
};

describe("/rolebuttons builder", () => {
	const t = useBot();

	it("a role button takes the emoji named like its role; its emoji menu lists the server's", async () => {
		const session = new FlowSession(t.discord, WORLD);
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (s: Step) => {
			const r = await session.run({ as: "owner", in: "general", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		const text = () =>
			t.discord.redact(
				messageTranscript(
					session.view(
						session
							.messagesFor(
								session.channel("general"),
								session.user("owner"),
							)
							.at(-1)!,
					),
					session.names(),
				),
			);
		await step({ slash: "rolebuttons" });
		await step({ select: ["Cool"], placeholder: "Add role buttons" });
		expect(text()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  [:cool: Cool]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Options⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await step({ click: "Cool" });
		expect(text()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## Button 1 of 1
			  Gives @Cool to whoever presses it, and takes it back when they press it again.
			  [:cool: Cool]
			  [Change the text]
			  ⟨select: No emoji⟩
			  ⟨select: Color⟩
			  ⟨select: The role it gives⟩
			  [◀️ Earlier](off) [▶️ Later](off) [Remove] [Done]"
		`);
		await step({ select: ["wave"], placeholder: "No emoji" });
		expect(text()).toContain("[:wave: Cool]");
	});

	/** A server with #general and #other, the bot's role above Cool, and its owner. */
	async function server() {
		const guild = t.discord.createGuild();
		guild.addChannel("general");
		guild.addChannel("other");
		guild.botRole.position = 10;
		guild.addRole("Cool");
		t.discord.deliverGuild(guild);
		await t.discord.eventsHandled();
		const session = panelSession(t.discord, guild);
		/** `user`'s builder (default the owner's), as they see it */
		const builder = (user = "owner") => {
			const u = session.user(user);
			const shown = session
				.messagesFor(session.channel("general"), u)
				.filter((m) => t.discord.ephemeralFor.get(m.id) === u.id)
				.map((m) =>
					t.discord.redact(
						messageTranscript(session.view(m), session.names()),
					),
				)
				.filter((m) => /Write the text|\[Done\]/.test(m));
			return shown.at(-1)!;
		};
		return {
			guild,
			session,
			/** what `user` (default the owner) sees last in #general */
			last: (user = "owner") => lastMessage(session, "general", user),
			builder,
		};
	}

	/** The form `user` has open: its title, and each field's label and description (not its notes). */
	function form(session: FlowSession, user = "owner") {
		const f = session.modals.get(user)!.data;
		const fields = f.components.filter((c) => c.label);
		return [
			f.title,
			...fields.map((c) =>
				[c.label, c.description].filter(Boolean).join(": "),
			),
		];
	}

	/** A design from the website: `texts` lines of text, then `rows` rows of five link buttons. */
	const design = (texts: number, rows = 0) =>
		designCode([
			...Array.from({ length: texts }, (_, i) => ({
				type: 10 as const,
				content: `Line ${i + 1}`,
			})),
			...Array.from({ length: rows }, (_, r) => ({
				type: 1 as const,
				components: Array.from({ length: 5 }, (_, b) => ({
					type: 2 as const,
					style: 5 as const,
					label: `Link ${r * 5 + b + 1}`,
					url: `https://${r * 5 + b + 1}.example`,
				})),
			})),
		]);

	it("a role chosen again, Save and Post a copy: what happened shows under the preview", async () => {
		const { session, builder } = await server();
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
			{ select: ["Cool"], placeholder: "Add role buttons" },
			{ select: ["Cool"], placeholder: "Add role buttons" },
		]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  -# @Cool has a button already.
			  [Cool]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Options⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await play(session, [{ click: "Post" }, { click: "Save" }]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Posted in #general: **Save** changes it there. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  -# Saved.
			  [Cool]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Options⟩
			  ⟨select: Post a copy in⟩
			  [Save] [Post a copy] [Go to the message](<https://discord.com/channels/<guild:test guild>/<channel:general>/<id>>)"
		`);
		await play(session, [
			{ select: ["other"], placeholder: "Post a copy in" },
			{ click: "Post a copy" },
		]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Posted in #general: **Save** changes it there. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  -# Posted a copy in #other.
			  [Cool]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Options⟩
			  ⟨select: Post a copy in⟩
			  [Save] [Post a copy] [Go to the message](<https://discord.com/channels/<guild:test guild>/<channel:general>/<id>>)"
		`);
		expect(lastMessage(session, "other", "owner")).toMatchInlineSnapshot(`
			"inter·punct:
			  ​
			  [Cool]"
		`);
	});

	/** The values the form `user` has open is filled with, by its fields' keys. */
	function formValues(session: FlowSession, user = "owner") {
		const values: Record<string, unknown> = {};
		JSON.stringify(session.modals.get(user)!.data, (_key, v: unknown) => {
			const input = v as { custom_id?: unknown; value?: unknown } | null;
			if (
				input &&
				typeof input === "object" &&
				typeof input.custom_id === "string" &&
				"value" in input
			)
				values[input.custom_id] = input.value;
			return v;
		});
		return values;
	}

	/** The messages in #general everyone sees (what was posted). */
	const publicIn = (session: FlowSession) =>
		session
			.messagesFor(session.channel("general"))
			.filter((m) => !t.discord.ephemeralFor.has(m.id));

	it("text that can't be posted is kept as typed: the builder says what's wrong, and Post waits", async () => {
		const { session, last, builder } = await server();
		const broken = design(1).slice(0, 20);
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
			{ click: "Write the text" },
			{ submit: { Text: broken } },
		]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: That design code is cut short or changed: copy it from the website again.
			  -# The text stays as you typed it, and can't be posted until that's fixed."
		`);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off.
			  ipd1.i65WKqksSFWyMjT
			  -# ⚠️ That design code is cut short or changed: copy it from the website again.
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await play(session, [{ click: "Write the text" }]);
		expect(formValues(session)).toEqual({ text: broken });
		await play(session, [{ click: "Post" }]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: That design code is cut short or changed: copy it from the website again.
			  -# The text stays as you typed it, and can't be posted until that's fixed."
		`);
		expect(publicIn(session)).toEqual([]);
		// fixed: posted
		await play(session, [
			{ click: "Write the text" },
			{ submit: { Text: "Pick a role" } },
			{ click: "Post" },
		]);
		expect(publicIn(session).map((m) => m.content)).toEqual([
			"Pick a role",
		]);
	});

	it("the text: too long, or a design whose link buttons join the buttons, as many as fit", async () => {
		const { session, last, builder } = await server();
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
			{ click: "Write the text" },
		]);
		expect(form(session)).toMatchInlineSnapshot(`
			[
			  "The message's text",
			  "Text: Shown above the buttons. Markdown works. Or a design code from the website.",
			]
		`);
		await play(session, [{ submit: { Text: "x".repeat(2001) } }]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: The text can have at most 2000 characters. For more, make it a design on the website.
			  -# The text stays as you typed it, and can't be posted until that's fixed."
		`);
		expect(builder()).toContain(
			"-# ⚠️ The text can have at most 2000 characters.",
		);
		await play(session, [{ click: "Write the text" }]);
		expect(formValues(session)).toEqual({ text: "x".repeat(2001) });
		await play(session, [
			{ click: "Write the text" },
			{ submit: { Text: design(1, 1) } },
		]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# ✨ A design from the website: it shows in full once posted.
			  Line 1
			  -# The design's link buttons are with the other buttons now.
			  [🔗 Link 1] [🔗 Link 2] [🔗 Link 3] [🔗 Link 4] [🔗 Link 5]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await play(session, [
			{ click: "Write the text" },
			{ submit: { Text: design(1, 4) } },
		]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# ✨ A design from the website: it shows in full once posted.
			  Line 1
			  -# Only 20 buttons fit: the design's last links were left out.
			  [🔗 Link 1] [🔗 Link 2] [🔗 Link 3] [🔗 Link 4] [🔗 Link 5]
			  [🔗 Link 1] [🔗 Link 2] [🔗 Link 3] [🔗 Link 4] [🔗 Link 5]
			  [🔗 Link 6] [🔗 Link 7] [🔗 Link 8] [🔗 Link 9] [🔗 Link 10]
			  [🔗 Link 11] [🔗 Link 12] [🔗 Link 13] [🔗 Link 14] [🔗 Link 15]
			  [✏️ Write the text] [🔗 Add a link](off)
			  ⟨select: Post in⟩
			  [Post]"
		`);
	});

	it("a design with too many parts for its buttons isn't posted", async () => {
		const { session, last } = await server();
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
			{ click: "Write the text" },
			{ submit: { Text: design(36) } },
			{ select: ["Cool"], placeholder: "Add role buttons" },
			{ click: "Add a link" },
			{ submit: { Text: "A", Link: "https://a.example" } },
			{ click: "Add a link" },
			{ submit: { Text: "B", Link: "https://b.example" } },
			{ click: "Add a link" },
			{ submit: { Text: "C", Link: "https://c.example" } },
			{ click: "Add a link" },
			{ submit: { Text: "D", Link: "https://d.example" } },
			{ click: "Post" },
		]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: The design and the buttons are too many parts for one message. Make the design smaller, or take some buttons off."
		`);
		// nothing was posted
		expect(
			session
				.messagesFor(session.channel("general"))
				.filter((m) => !t.discord.ephemeralFor.has(m.id)),
		).toEqual([]);
	});

	it("link buttons: a link that can't be opened is kept as typed and its button says what's wrong; a button needs text or an emoji", async () => {
		const { session, last, builder } = await server();
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
		]);
		const answers: string[] = [];
		for (const [label, link] of [
			["A", "not a link"],
			["B", "ftp://example.com"],
			["C", "   "],
		] as const) {
			await play(session, [
				{ click: "Add a link" },
				{ submit: { Text: label, Link: link } },
			]);
			answers.push(last());
		}
		expect(answers).toMatchInlineSnapshot(`
			[
			  "inter·punct (only owner, owner used a component):
			  :warning: Invalid URL. URL must start with \`http://\` or \`https://\`
			  -# The button keeps the link as you typed it, and can't be posted until that's fixed.",
			  "inter·punct (only owner, owner used a component):
			  :warning: URL must start with \`http://\` or \`https://\`
			  -# The button keeps the link as you typed it, and can't be posted until that's fixed.",
			  "inter·punct (only owner, owner used a component):
			  :warning: No URL
			  -# The button keeps the link as you typed it, and can't be posted until that's fixed.",
			]
		`);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  [⚠️ A] [⚠️ B] [⚠️ C]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await play(session, [{ click: "⚠️ A" }]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## Button 1 of 3
			  Opens not a link.
			  -# ⚠️ Invalid URL. URL must start with \`http://\` or \`https://\`
			  [⚠️ A]
			  [Change the text] [Change the link]
			  ⟨select: No emoji⟩
			  [◀️ Earlier](off) [▶️ Later] [Remove] [Done]"
		`);
		await play(session, [{ click: "Change the link" }]);
		expect(formValues(session)).toEqual({ url: "not a link" });
		await play(session, [
			{ submit: { Link: "https://example.com" } },
			{ click: "Done" },
			{ click: "⚠️ B" },
			{ click: "Remove" },
			{ click: "⚠️ C" },
			{ click: "Remove" },
			{ click: "🔗 A" },
		]);
		expect(builder()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /rolebuttons):
			  ## Button 1 of 1
			  Opens https://example.com.
			  [🔗 A]
			  [Change the text] [Change the link]
			  ⟨select: No emoji⟩
			  [◀️ Earlier](off) [▶️ Later](off) [Remove] [Done]"
		`);
		await play(session, [{ click: "Change the link" }]);
		expect(form(session)).toMatchInlineSnapshot(`
			[
			  "The button's link",
			  "Link",
			]
		`);
		await play(session, [{ submit: { Link: "example.com" } }]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: Invalid URL. URL must start with \`http://\` or \`https://\`
			  -# The button keeps the link as you typed it, and can't be posted until that's fixed."
		`);
		// Post waits until it's fixed
		await play(session, [{ click: "Done" }, { click: "Post" }]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: Invalid URL. URL must start with \`http://\` or \`https://\`
			  -# The button keeps the link as you typed it, and can't be posted until that's fixed."
		`);
		expect(publicIn(session)).toEqual([]);
		await play(session, [{ click: "⚠️ A" }]);
		await play(session, [{ click: "Change the text" }]);
		expect(form(session)).toMatchInlineSnapshot(`
			[
			  "The button's text",
			  "Text: Empty is fine when it has an emoji.",
			]
		`);
		await play(session, [{ submit: { Text: "" } }]);
		expect(last()).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used a component):
			  :warning: A button needs text or an emoji."
		`);
	});

	describe("saved panels", () => {
		/** A panel the old editor saved: the server's (`owner` its id) or a member's. */
		async function savePanel(
			owner: string,
			name: string,
			data: unknown,
			by: string,
		) {
			await t.bot.query(
				"insert into panels (owner_id, name, created_by, last_updated, data) values (?, ?, ?, ?, ?)",
				[owner, name, by, Date.now(), JSON.stringify(data)],
			);
		}

		/** The server's panel `rules` (buttons of each kind the old editor saved) and the owner's `mine`. */
		async function saved(guild: FakeGuild) {
			await savePanel(
				guild.id,
				"rules",
				{
					content: "Read the rules",
					rows: [
						[
							{
								color: "primary",
								label: "Pick",
								action: { kind: "role" },
							},
							{
								color: "secondary",
								label: "Link",
								action: { kind: "link" },
							},
							{
								color: "secondary",
								label: "Nothing",
								action: { kind: "nothing" },
							},
							{
								color: "secondary",
								label: "Other",
								action: { kind: "open_ticket" },
							},
						],
					],
				},
				guild.owner.id,
			);
			await savePanel(
				guild.owner.id,
				"mine",
				{ content: "Mine", rows: [] },
				guild.owner.id,
			);
		}

		it("a saved link longer than Discord takes isn't posted; its form starts empty", async () => {
			const { guild, session, last } = await server();
			await savePanel(
				guild.id,
				"long",
				{
					content: "Our links",
					rows: [
						[
							{
								color: "secondary",
								label: "Docs",
								action: {
									kind: "link",
									url:
										"https://example.com/" +
										"a".repeat(600),
								},
							},
						],
					],
				},
				guild.owner.id,
			);
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
				{ select: ["long"], placeholder: "Or open a saved panel" },
				{ click: "Post" },
			]);
			// not posted: Post names what's wrong
			expect(publicIn(session)).toEqual([]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: URL must be less than 512 characters
				  -# The button keeps the link as you typed it, and can't be posted until that's fixed."
			`);
			// its link's form starts empty: Discord refuses a form whose value is longer than the field takes
			await play(session, [
				{ click: "⚠️ Docs" },
				{ click: "Change the link" },
			]);
			const input = JSON.stringify(
				session.modals.get("owner")!.data.components,
			);
			expect(input).toContain('"max_length":512');
			expect(input).not.toContain('"value"');
		});

		it("open from the builder's menu; each button's page says what it does", async () => {
			const { guild, session, builder } = await server();
			await saved(guild);
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
			]);
			const menu = allComponents(
				session
					.messagesFor(session.channel("general"), guild.owner)
					.at(-1)!.components as Component[],
			).find((c) => c.placeholder === "Or open a saved panel")!;
			expect(menu.options!.map((o) => `${o.label}: ${o.description}`))
				.toMatchInlineSnapshot(`
				[
				  "rules: The server's",
				  "mine: Yours",
				]
			`);
			await play(session, [
				{ select: ["rules"], placeholder: "Or open a saved panel" },
			]);
			expect(builder()).toMatchInlineSnapshot(`
				"inter·punct (only owner, edited, owner used /rolebuttons):
				  ## 🔘 A message with buttons
				  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
				  Read the rules
				  [Pick] [⚠️ Link] [Nothing] [Other]
				  [✏️ Write the text] [🔗 Add a link]
				  ⟨select: Add role buttons⟩
				  ⟨select: Options⟩
				  ⟨select: Post in⟩
				  [Post]"
			`);
			const pages: string[] = [];
			for (const button of ["Pick", "⚠️ Link", "Nothing", "Other"]) {
				await play(session, [{ click: button }]);
				pages.push(builder().split("\n")[2]!);
				await play(session, [{ click: "Done" }]);
			}
			expect(pages).toMatchInlineSnapshot(`
				[
				  "  Choose the role it gives.",
				  "  Opens a link.",
				  "  Does nothing when pressed.",
				  "  Does something inter·punct can't change here.",
				]
			`);
		});

		it("a panel deleted since the builder opened", async () => {
			const { guild, session, last } = await server();
			await saved(guild);
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
			]);
			await t.bot.query("delete from panels where name = ?", ["rules"]);
			await play(session, [
				{ select: ["rules"], placeholder: "Or open a saved panel" },
			]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: That panel was deleted."
			`);
		});
	});

	it("which roles a member may put on a button", async () => {
		const { guild, session, last } = await server();
		const managers = guild.addRole("managers", Perm.ManageGuild);
		const mods = guild.addRole("mods", Perm.ManageGuild | Perm.ManageRoles);
		guild.updateRole(mods, { position: 5 });
		const above = guild.addRole("Above mods");
		guild.updateRole(above, { position: 7 });
		const high = guild.addRole("High");
		guild.updateRole(high, { position: 20 });
		const booster = guild.addRole("Booster");
		guild.updateRole(booster, { managed: true });
		const gone = guild.addRole("Gone");
		const manager = guild.addUser("manager", [managers]);
		const mod = guild.addUser("mod", [mods]);
		await t.discord.eventsHandled();
		session.users.set("manager", manager);
		session.users.set("mod", mod);
		for (const r of [managers, mods, above, high, booster, gone])
			session.roles.set(r.name, r);
		const answers: string[] = [];
		/** `user` chooses the role `name` (or the one with id `id`) in a builder of their own. */
		const choose = async (user: string, name: string, id = name) => {
			await play(session, [
				{ as: user, in: "general", slash: "rolebuttons" },
				{ select: [id], placeholder: "Add role buttons" },
			]);
			answers.push(`${user}, ${name}: ${last(user)}`);
		};
		await choose("owner", "@everyone", guild.id);
		await choose("owner", "Booster");
		await choose("owner", "High");
		await choose("manager", "Cool");
		await choose("mod", "Above mods");
		// deleted after it was chosen, before the bot heard of the choice
		guild.roles.splice(guild.roles.indexOf(gone), 1);
		t.discord.dispatch("GUILD_ROLE_DELETE", {
			guild_id: guild.id,
			role_id: gone.id,
		});
		await t.discord.eventsHandled();
		await choose("owner", "Gone", gone.id);
		guild.setRolePermissions(guild.botRole, Perm.ManageGuild);
		await t.discord.eventsHandled();
		await choose("owner", "Cool");
		expect(answers).toMatchInlineSnapshot(`
			[
			  "owner, @everyone: inter·punct (only owner, owner used a component):
			  :warning: @everyone can't be given with a button.",
			  "owner, Booster: inter·punct (only owner, owner used a component):
			  :warning: @Booster belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it.",
			  "owner, High: inter·punct (only owner, owner used a component):
			  :warning: inter·punct can't give @High: it isn't below inter·punct's highest role. Drag inter·punct's role above it in Server Settings → Roles.",
			  "manager, Cool: inter·punct (only manager, manager used a component):
			  :warning: You need the **Manage Roles** permission to make role buttons.",
			  "mod, Above mods: inter·punct (only mod, mod used a component):
			  :warning: You can't give @Above mods: it isn't below your highest role.",
			  "owner, Gone: inter·punct (only owner, owner used a component):
			  :warning: That role was deleted.",
			  "owner, Cool: inter·punct (only owner, owner used a component):
			  :warning: inter·punct needs the **Manage Roles** permission to give roles. Give it to inter·punct's role in Server Settings → Roles.",
			]
		`);
	});

	describe("pick one, and Choose roles", () => {
		/** A server with roles Red and Blue below the bot's, a member, and the owner's posted panel of them. */
		async function posted(options: string[]) {
			const guild = t.discord.createGuild();
			guild.addChannel("general");
			guild.botRole.position = 10;
			guild.addRole("Red");
			guild.addRole("Blue");
			const member = guild.addUser("member");
			t.discord.deliverGuild(guild);
			await t.discord.eventsHandled();
			const session = panelSession(t.discord, guild);
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
				{ select: ["Red", "Blue"], placeholder: "Add role buttons" },
				{ select: options, placeholder: "Options" },
				{ click: "Post" },
			]);
			const roles = () =>
				guild.members
					.get(member.id)!
					.roles.map(
						(id) => guild.roles.find((r) => r.id === id)!.name,
					)
					.sort();
			return {
				session,
				roles,
				last: (user = "member") =>
					lastMessage(session, "general", user),
			};
		}

		it("members pick one: a role button takes off the other roles", async () => {
			const { session, roles, last } = await posted([
				"Members pick one of the roles",
			]);
			await play(session, [
				{ as: "member", in: "general", click: "Red" },
			]);
			expect(roles()).toEqual(["Red"]);
			await play(session, [
				{ as: "member", in: "general", click: "Blue" },
			]);
			expect(roles()).toEqual(["Blue"]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only member, member used a component):
				  You have @Blue now, in place of @Red. Press the button again to take it off."
			`);
			await play(session, [
				{ as: "member", in: "general", click: "Blue" },
			]);
			expect(roles()).toEqual([]);
		});

		it("Choose roles: a private menu of the roles with the member's own chosen; choosing gives and takes off", async () => {
			const { session, roles, last } = await posted([
				"A Choose roles button",
			]);
			expect(last("owner")).toContain("[Choose roles]");
			await play(session, [
				{ as: "member", in: "general", click: "Red" },
				{ click: "Choose roles" },
			]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only member, member used a component):
				  **Choose your roles**
				  -# The ones you leave out are taken off.
				  ⟨select: None⟩"
			`);
			await play(session, [{ select: ["Blue"], placeholder: "None" }]);
			expect(roles()).toEqual(["Blue"]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only member, edited, member used a component):
				  **Choose your roles**
				  -# The ones you leave out are taken off.
				  Gave you @Blue.
				  Took @Red off.
				  ⟨select: None⟩"
			`);
		});

		it("Choose roles on a panel whose members pick one: one role at a time", async () => {
			const { session, roles } = await posted([
				"Members pick one of the roles",
				"A Choose roles button",
			]);
			await play(session, [
				{ as: "member", in: "general", click: "Choose roles" },
				{ select: ["Red"], placeholder: "None" },
			]);
			expect(roles()).toEqual(["Red"]);
			await play(session, [{ select: ["Blue"], placeholder: "None" }]);
			expect(roles()).toEqual(["Blue"]);
		});

		it("Edit buttons reads the options back from the posted message", async () => {
			const { session, last } = await posted([
				"Members pick one of the roles",
				"A Choose roles button",
			]);
			await play(session, [
				{
					as: "owner",
					in: "general",
					menu: "interpunct",
					on: { contains: "[Choose roles]" },
				},
				{ click: "Edit buttons" },
			]);
			expect(last("owner")).toContain("[Red] [Blue] [Choose roles]");
			await play(session, [{ click: "Red", on: { contains: "Save" } }]);
			expect(last("owner")).toContain(
				"Gives @Red to whoever presses it in place of the message's other roles",
			);
		});
	});

	it("Type an emoji…: a button takes a unicode emoji", async () => {
		const { session, builder } = await server();
		await play(session, [
			{ as: "owner", in: "general", slash: "rolebuttons" },
			{ select: ["Cool"], placeholder: "Add role buttons" },
			{ click: "Cool" },
			{ select: ["Type an emoji…"], placeholder: "No emoji" },
			{ submit: { Emoji: "🏆" } },
			{ click: "Done" },
		]);
		expect(builder()).toContain("[🏆 Cool]");
	});

	describe("Edit buttons (Apps → interpunct)", () => {
		it("a permission removed between the menu and the button is refused", async () => {
			const { guild, session, last } = await server();
			const mods = guild.addRole("mods", Perm.ManageGuild);
			const mod = guild.addUser("mod", [mods]);
			await t.discord.eventsHandled();
			session.users.set("mod", mod);
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
				{ select: ["Cool"], placeholder: "Add role buttons" },
				{ click: "Post" },
				{ as: "mod", menu: "interpunct", on: { contains: "[Cool]" } },
			]);
			guild.setRolePermissions(mods, 0n);
			await t.discord.eventsHandled();
			await play(session, [{ click: "Edit buttons" }]);
			expect(last("mod")).toMatchInlineSnapshot(`
				"inter·punct (only mod, mod used a component):
				  :warning: You need the **Manage Server** permission to change this message."
			`);
		});

		it("a message whose buttons were taken off since the menu opened", async () => {
			const { session, last } = await server();
			await play(session, [
				{ as: "owner", in: "general", slash: "rolebuttons" },
				{ select: ["Cool"], placeholder: "Add role buttons" },
				{ click: "Write the text" },
				{ submit: { Text: "Pick a role" } },
				{ click: "Post" },
				{ menu: "interpunct", on: { contains: "Pick a role" } },
				// the builder is still open: its button taken off, and saved
				{ click: "Cool", on: { contains: "Save" } },
				{ click: "Remove" },
				{ click: "Save" },
				{ click: "Edit buttons" },
			]);
			expect(last()).toMatchInlineSnapshot(`
				"inter·punct (only owner, owner used a component):
				  :warning: That message isn't one of mine with buttons."
			`);
		});
	});
});
