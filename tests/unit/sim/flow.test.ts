// The flow runner's parts that don't need a bot (sim/flow/): the flow format, slash
// option trees, modal answers, message text, and waiting for the bot to go quiet.

import { afterEach, describe, expect, it } from "vitest";
import {
	rows,
	describeStep,
	parseFlow,
	setupFor,
	stepKind,
	stepsFor,
} from "../../../sim/flow/format";
import { modalAnswers } from "../../../sim/flow/modal-answers";
import { FlowSession } from "../../../sim/flow/runner";
import { waitForBot } from "../../../sim/fake-discord/waiting";
import {
	buildSlashOptions,
	mentionSigil,
	OPTION,
	type SlashCommandDef,
} from "../../../sim/flow/slash";
import {
	controlsText,
	findButton,
	findSelect,
	messageTranscript,
	namePattern,
	plainText,
	typed,
	buttonText,
	type Component,
	type Names,
} from "../../../sim/flow/view";
import { FakeDiscord } from "../../../sim/fake-discord";
import { layoutText } from "../../harness/layout";
import { viewMessage } from "../helpers/view-message";

describe("modal answers", () => {
	it("a required field left empty fails, as Discord won't submit it", () => {
		const form = [
			{
				type: 18,
				label: "Channel",
				component: { type: 8, custom_id: "c" },
			},
			{
				type: 18,
				label: "Note",
				component: { type: 4, custom_id: "n", required: false },
			},
		] as Component[];
		expect(() => modalAnswers(form, {})).toThrow(
			/"Channel" required: Discord won't submit the form without it/,
		);
		expect(() => modalAnswers(form, { Channel: ["1"] })).not.toThrow();
	});
});

describe("flow format", () => {
	it("a step has exactly one action", () => {
		expect(stepKind({ send: "hi" })).toBe("send");
		expect(() => stepKind({ send: "a", click: "b" })).toThrow(
			/exactly one/,
		);
		expect(() =>
			parseFlow({ name: "x", steps: [{ as: "member" }] }, "x.json"),
		).toThrow(/x.json: step 1: a step has exactly one of/);
		expect(() => parseFlow({ steps: [] })).toThrow(/no name/);
	});

	it("a story's rows: each left step paired with its right step", () => {
		const flow = parseFlow(
			{
				name: "story",
				steps: [
					{ send: "a" },
					{
						note: "the hard part",
						before: { send: "b1", draft: true },
						after: [
							{ click: "c" },
							{ submit: { X: "1" }, draft: true },
						],
					},
					{ before: { enter: true }, after: { submit: {} } },
					{ expect: { channel: "general" } },
					{
						before: { nothing: "no command for it" },
						after: [{ join: "newbie" }],
					},
				],
			},
			"story.json",
		);
		const texts = (steps: object[]) =>
			steps.map((s) => describeStep(s as never));
		expect(texts(stepsFor(flow, "before"))).toEqual([
			'sends "a"',
			'types "b1" (doesn\'t send it yet)',
			"presses Enter: sends what they typed",
			"checks that #general exists",
			"nothing to do here: no command for it",
		]);
		expect(texts(stepsFor(flow, "after"))).toEqual([
			'sends "a"',
			"clicks [c]",
			"fills in the form (X)",
			"submits the form",
			"checks that #general exists",
			"newbie joins the server",
		]);
		expect(
			rows(flow).map((x) => [
				x.shared,
				x.before.length,
				x.after.length,
				x.note,
			]),
		).toEqual([
			[true, 1, 1, undefined],
			[false, 1, 2, "the hard part"],
			[false, 1, 1, undefined],
			[true, 1, 1, undefined],
			[false, 1, 1, undefined],
		]);
	});

	it("a world's setup can differ per side, in rows like the story's", () => {
		const world = {
			setup: [
				{ send: "shared" },
				{ before: { send: "old way" }, after: [{ slash: "new" }] },
			],
		};
		const flow = parseFlow(
			{ name: "x", world, steps: [{ send: "a" }] },
			"x.json",
		);
		expect(setupFor(flow.world!, "before")).toEqual([
			{ send: "shared" },
			{ send: "old way" },
		]);
		expect(setupFor(flow.world!, "after")).toEqual([
			{ send: "shared" },
			{ slash: "new" },
		]);
		expect(() =>
			parseFlow(
				{
					name: "x",
					world: { setup: [{ before: { send: "a" } }] },
					steps: [],
				},
				"x.json",
			),
		).toThrow(/x.json: setup row 1: "after" has no step/);
	});

	it("a row needs a step on both sides, so the two can't drift apart", () => {
		for (const row of [
			{ before: [], after: { click: "c" } },
			{ before: { send: "a" }, after: null },
			{ before: [{ send: "a" }, null], after: { click: "c" } },
			{ after: { click: "c" } },
		])
			expect(() =>
				parseFlow({ name: "x", steps: [{ send: "a" }, row] }, "x.json"),
			).toThrow(/x.json: row 2: "(before|after)" has no step/);
		expect(() =>
			parseFlow(
				{
					name: "x",
					steps: [{ before: [{ as: "a" }], after: { send: "b" } }],
				},
				"x.json",
			),
		).toThrow(/x.json: step 1: a step has exactly one of/);
		expect(() =>
			parseFlow(
				{ name: "x", steps: [{ click: "c", draft: true }] },
				"x.json",
			),
		).toThrow(/only send, slash and submit can be a draft/);
		expect(() =>
			parseFlow(
				{
					name: "x",
					steps: [{ click: "c", replyTo: { from: "bot" } }],
				},
				"x.json",
			),
		).toThrow(/x.json: step 1: only a send can be a reply/);
		expect(
			describeStep({ send: "ip!rules", replyTo: { contains: "rules?" } }),
		).toBe('sends "ip!rules" as a reply');
	});

	it("a world may be a preset's name: the default world with the preset's users", () => {
		const flow = parseFlow({ name: "x", world: "you", steps: [] });
		expect(flow.world).toEqual({ users: [{ name: "you", owner: true }] });
		expect(
			parseFlow({ name: "x", world: "alice and bob", steps: [] }).world
				?.users,
		).toEqual([{ name: "alice", owner: true }, { name: "bob" }]);
		expect(() =>
			parseFlow({ name: "x", world: "nobody", steps: [] }, "x.json"),
		).toThrow(
			/x.json: no world preset "nobody" \(there are "you", "alice and bob"\)/,
		);
		const world = { users: [{ name: "carol", owner: true }] };
		expect(parseFlow({ name: "x", world, steps: [] }).world).toBe(world);
	});

	it("describes steps for the demo", () => {
		expect(describeStep({ as: "admin", slash: "msgs send" })).toBe(
			"admin: /msgs send",
		);
		expect(
			describeStep({
				slash: "set prefix",
				options: { to: "!" },
				in: "config",
			}),
		).toBe("/set prefix to:! (#config)");
		expect(describeStep({ click: "Join Game" })).toBe("clicks [Join Game]");
		expect(
			describeStep({
				expect: { last: { from: "bot", contains: ["a", "b"] } },
			}),
		).toBe('checks that the last message is from bot and says "a", "b"');
		expect(describeStep({ submit: { Message: "x" } })).toBe(
			"submits the form (Message)",
		);
	});
});

const ticket: SlashCommandDef = {
	name: "ticket",
	options: [
		{
			type: 1,
			name: "category",
			options: [{ type: 7, name: "channel", required: true }],
		},
		{
			type: 2,
			name: "set",
			options: [
				{
					type: 1,
					name: "limit",
					options: [
						{ type: 4, name: "count", required: true },
						{ type: 5, name: "dm" },
						{
							type: 3,
							name: "mode",
							choices: [{ name: "Fast", value: "f" }],
						},
					],
				},
			],
		},
	],
};
const entity = (type: number, v: string) => `${type}:${v}`;

describe("buildSlashOptions", () => {
	it("nests subcommand groups and converts values by type", () => {
		expect(
			buildSlashOptions(
				ticket,
				["set", "limit"],
				{ count: "3", dm: "true", mode: "Fast" },
				entity,
			),
		).toEqual([
			{
				type: 2,
				name: "set",
				options: [
					{
						type: 1,
						name: "limit",
						options: [
							{ type: 4, name: "count", value: 3 },
							{ type: 5, name: "dm", value: true },
							{ type: 3, name: "mode", value: "f" },
						],
					},
				],
			},
		]);
	});

	it("resolves users, channels and roles by name", () => {
		expect(
			buildSlashOptions(
				ticket,
				["category"],
				{ channel: "TICKETS" },
				entity,
			),
		).toEqual([
			{
				type: 1,
				name: "category",
				options: [{ type: 7, name: "channel", value: "7:TICKETS" }],
			},
		]);
	});

	it("a subcommand named like its group gets the subcommand type", () => {
		// `/rank set set`: the group "set" holds a subcommand "set"
		const rank: SlashCommandDef = {
			name: "rank",
			options: [
				{
					type: 2,
					name: "set",
					options: [
						{
							type: 1,
							name: "set",
							options: [
								{ type: 4, name: "count", required: true },
							],
						},
					],
				},
			],
		};
		expect(
			buildSlashOptions(rank, ["set", "set"], { count: "3" }, entity),
		).toEqual([
			{
				type: 2,
				name: "set",
				options: [
					{
						type: 1,
						name: "set",
						options: [{ type: 4, name: "count", value: 3 }],
					},
				],
			},
		]);
	});

	it("errors say what exists", () => {
		expect(() => buildSlashOptions(ticket, [], {}, entity)).toThrow(
			"/ticket needs a subcommand: category, set",
		);
		expect(() => buildSlashOptions(ticket, ["nope"], {}, entity)).toThrow(
			'/ticket has no subcommand "nope" here (there are category, set)',
		);
		expect(() =>
			buildSlashOptions(ticket, ["category"], { chan: "x" }, entity),
		).toThrow('has no option "chan" (there are channel)');
		expect(() =>
			buildSlashOptions(ticket, ["category"], {}, entity),
		).toThrow("/ticket category needs channel");
		expect(() =>
			buildSlashOptions(ticket, ["set", "limit"], { count: "x" }, entity),
		).toThrow('option count: "x" is not a number');
	});

	it("an autocomplete marks the focused option and skips the required check", () => {
		expect(
			buildSlashOptions(
				ticket,
				["category"],
				{ channel: "TIC" },
				entity,
				"channel",
			),
		).toEqual([
			{
				type: 1,
				name: "category",
				options: [
					{ type: 7, name: "channel", value: "TIC", focused: true },
				],
			},
		]);
	});
});

describe("modalAnswers", () => {
	it("a color picker: #RRGGBB as Discord's number, empty as null, its default when not answered", () => {
		const picker = (custom_id: string, extra: Partial<Component> = {}) => ({
			type: 18,
			label: custom_id,
			component: { type: 28, custom_id, required: false, ...extra },
		});
		const out = modalAnswers(
			[
				picker("a"),
				picker("b"),
				picker("c", { default: 0x5865f2 }),
				picker("d"),
			],
			{ a: "#57F287", b: "", d: "ed4245" },
		);
		expect(
			(out as { component: { value: unknown } }[]).map(
				(l) => l.component.value,
			),
		).toEqual([0x57f287, null, 0x5865f2, 0xed4245]);
		expect(() => modalAnswers([picker("a")], { a: "green" })).toThrow(
			"a color picker's answer is #RRGGBB, not green",
		);
		// a required picker left empty: Discord's client doesn't submit
		expect(() =>
			modalAnswers(
				[{ ...picker("a"), component: { type: 28, custom_id: "a" } }],
				{},
			),
		).toThrow();
	});

	it("old modals: action rows of text inputs, prefilled values kept", () => {
		expect(
			modalAnswers(
				[
					{
						type: 1,
						components: [
							{ type: 4, custom_id: "value", label: "Message" },
						],
					},
					{
						type: 1,
						components: [
							{
								type: 4,
								custom_id: "part2",
								label: "More",
								value: "kept",
							},
						],
					},
				],
				{ Message: "hi" },
			),
		).toEqual([
			{
				type: 1,
				components: [{ type: 4, custom_id: "value", value: "hi" }],
			},
			{
				type: 1,
				components: [{ type: 4, custom_id: "part2", value: "kept" }],
			},
		]);
	});

	it("labelled inputs: selects, radio groups, checkboxes, uploads", () => {
		const label = (l: string, component: Component) => ({
			type: 18,
			label: l,
			component,
		});
		const out = modalAnswers(
			[
				{ type: 10, content: "Intro" },
				label("Role", { type: 6, custom_id: "role" }),
				label("Size", {
					type: 21,
					custom_id: "size",
					options: [
						{ label: "Big", value: "b" },
						{ label: "Small", value: "s" },
					],
				}),
				label("Tags", {
					type: 22,
					custom_id: "tags",
					options: [
						{ label: "A", value: "a" },
						{ label: "B", value: "b" },
					],
				}),
				label("Agree", { type: 23, custom_id: "agree" }),
				label("Pick", {
					type: 3,
					custom_id: "pick",
					options: [{ label: "One", value: "1" }],
				}),
			],
			{
				role: ["111"],
				Size: "Small",
				Tags: ["A", "B"],
				Agree: true,
				Pick: "One",
			},
		);
		expect(out.map((c: any) => c.component)).toEqual([
			{ id: 4, type: 6, custom_id: "role", values: ["111"] },
			{ id: 6, type: 21, custom_id: "size", value: "s" },
			{ id: 8, type: 22, custom_id: "tags", values: ["a", "b"] },
			{ id: 10, type: 23, custom_id: "agree", value: true },
			{ id: 12, type: 3, custom_id: "pick", values: ["1"] },
		]);
	});

	it("an answer for a field the form doesn't have is an error", () => {
		expect(() =>
			modalAnswers(
				[
					{
						type: 18,
						label: "Note",
						component: { type: 4, custom_id: "n" },
					},
				],
				{ Nope: "x" },
			),
		).toThrow("the form has no field Nope (it has Note)");
	});
});

const names: Names = {
	"100000000000000001": { kind: "user", name: "member" },
	"100000000000000002": { kind: "channel", name: "general" },
	"100000000000000003": { kind: "role", name: "Admin" },
};
describe("message text", () => {
	it("mentions, custom emoji, timestamps and command mentions as text", () => {
		expect(
			plainText(
				"<@100000000000000001> <@!100000000000000001> <#100000000000000002> <@&100000000000000003> <:r:123> <a:spin:456> <t:0:R> </ticket set:789> <@5>",
				names,
			),
		).toBe(
			"@member @member #general @Admin :r: :spin: 1970-01-01T00:00:00.000Z /ticket set @unknown",
		);
	});

	it("finds buttons by label, emoji or custom_id, and selects by placeholder", () => {
		const m = viewMessage({
			components: [
				{
					type: 1,
					components: [
						{ type: 2, label: "Join", custom_id: "j" },
						{
							type: 2,
							custom_id: "r",
							label: "Rules",
							emoji: { id: "1", name: "rules" },
						},
						{ type: 2, custom_id: "x", emoji: { name: "🗑️" } },
					],
				},
				{
					type: 9,
					components: [{ type: 10, content: "hi" }],
					accessory: { type: 2, label: "Back", custom_id: "b" },
				},
				{
					type: 1,
					components: [
						{ type: 6, custom_id: "roles", placeholder: "Roles" },
					],
				},
			],
		});
		expect(findButton(m, "Join")?.custom_id).toBe("j");
		expect(findButton(m, ":rules: Rules")?.custom_id).toBe("r");
		expect(findButton(m, "🗑️")?.custom_id).toBe("x");
		expect(findButton(m, "Back")?.custom_id).toBe("b");
		expect(findButton(m, "b")?.custom_id).toBe("b");
		expect(findButton(m, "Nope")).toBeUndefined();
		expect(findSelect(m, "Roles")?.custom_id).toBe("roles");
		expect(findSelect(m)?.custom_id).toBe("roles");
		expect(controlsText(m)).toEqual([
			"[Join] [:rules: Rules] [🗑️]",
			"[Back]",
			"⟨select: Roles⟩",
		]);
	});

	it("an overflow menu's items are pressed as buttons; a collapsible's parts show their labels and what they hold", () => {
		const m = viewMessage({
			flags: 1 << 15,
			components: [
				{
					type: 24,
					items: [
						{
							label: "First",
							components: [
								{ type: 10, content: "inside" },
								{
									type: 1,
									components: [
										{
											type: 2,
											label: "Go",
											custom_id: "g",
										},
										{
											type: 25,
											groups: [
												{
													components: [
														{
															type: 26,
															label: "Edit",
															custom_id: "e",
														},
													],
												},
												{
													label: "Danger",
													components: [
														{
															type: 26,
															style: 2,
															label: "Remove",
															custom_id: "r",
														},
														{
															type: 26,
															style: 3,
															label: "Site",
															url: "https://example.com/",
														},
													],
												},
											],
										},
									],
								},
							],
						},
						{
							label: "Second",
							components: [{ type: 10, content: "more" }],
						},
					],
				},
				{
					type: 9,
					components: [{ type: 10, content: "an item" }],
					accessory: {
						type: 25,
						groups: [
							{
								components: [
									{
										type: 26,
										label: "Rename",
										custom_id: "n",
									},
								],
							},
						],
					},
				},
			],
		});
		expect(findButton(m, "Remove")?.custom_id).toBe("r");
		expect(findButton(m, "Rename")?.custom_id).toBe("n");
		expect(controlsText(m)).toEqual([
			"[Go] ⟨⋯ [Edit] [Remove] [Site](<https://example.com/>)⟩",
			"⟨⋯ [Rename]⟩",
		]);
		expect(messageTranscript(m, names)).toBe(
			[
				"inter·punct:",
				"  [collapsible: First / Second]",
				"  inside",
				"  more",
				"  an item",
				"  [Go] ⟨⋯ [Edit] [Remove] [Site](<https://example.com/>)⟩",
				"  ⟨⋯ [Rename]⟩",
			].join("\n"),
		);
	});

	it("a link button and a disabled button, in a row and beside a text", () => {
		const link = {
			type: 2,
			style: 5,
			label: "Site",
			url: "https://example.com/",
		};
		const off = { type: 2, label: "Off", custom_id: "o", disabled: true };
		const components = [
			{ type: 1, components: [link, off] },
			{
				type: 9,
				components: [{ type: 10, content: "a" }],
				accessory: link,
			},
			{
				type: 9,
				components: [{ type: 10, content: "b" }],
				accessory: off,
			},
		];
		// one form for both: a link shows its url, any disabled button "(off)"
		const lines = [
			"[Site](<https://example.com/>) [Off](off)",
			"[Site](<https://example.com/>)",
			"[Off](off)",
		];
		expect(controlsText(viewMessage({ components }))).toEqual(lines);
		expect(layoutText({ components }).split("\n").slice(2)).toEqual(lines);
	});

	it("a transcript shows who sees it, embeds, layouts, files, polls and reactions", () => {
		expect(
			messageTranscript(
				viewMessage({
					content: "Hi <@100000000000000001>",
					ephemeralFor: "100000000000000001",
					edited: true,
					interaction: { user: "member", name: "ticket" },
					embeds: [
						{
							title: "Card",
							description: "desc",
							fields: [{ name: "a", value: "b" }],
							footer: { text: "foot" },
						},
					],
					components: [
						{
							type: 17,
							components: [
								{ type: 10, content: "## Title" },
								{
									type: 12,
									items: [
										{ media: { url: "https://x/a.png" } },
									],
								},
								{
									type: 13,
									file: { url: "attachment://board.txt" },
								},
							],
						},
					],
					attachments: [{ id: "1", filename: "log.txt", url: "u" }],
					poll: {
						question: { text: "Lunch?" },
						answers: [
							{ poll_media: { text: "Pizza" } },
							{ poll_media: { text: "Soup" } },
						],
					},
					reactions: [{ emoji: "👍", count: 2, users: [] }],
				}),
				names,
			),
		).toBe(
			[
				"inter·punct (only member, edited, member used /ticket):",
				"  Hi @member",
				"  > **Card**",
				"  > desc",
				"  > a: b",
				"  > foot",
				"  ## Title",
				"  [gallery: https://x/a.png]",
				"  [file attachment://board.txt]",
				"  [attachment log.txt]",
				"  [poll] Lunch?: Pizza / Soup",
				"  👍 2",
			].join("\n"),
		);
	});

	it("a deferred reply shows as thinking", () => {
		expect(messageTranscript(viewMessage({ flags: 1 << 7 }), names)).toBe(
			"inter·punct:\n  (thinking…)",
		);
	});
});

describe("waitForBot", () => {
	let discord: FakeDiscord | undefined;
	// the requests a test made: answered before the fake stops, so none is cut off
	// (ECONNRESET, an unhandled rejection that fails the whole run)
	const requests: Promise<unknown>[] = [];
	afterEach(async () => {
		await Promise.allSettled(requests.splice(0));
		await discord?.stop();
		discord = undefined;
	});
	const get = (d: FakeDiscord) => {
		const r = fetch(`${d.apiUrl}/v10/users/@me`, {
			headers: { authorization: `Bot ${d.token}` },
		});
		requests.push(r);
		return r;
	};

	it("returns once the bot has stayed idle for settleMs", async () => {
		discord = await FakeDiscord.start();
		const start = Date.now();
		await waitForBot(discord, { settleMs: 50 });
		expect(Date.now() - start).toBeGreaterThanOrEqual(45);
		expect(Date.now() - start).toBeLessThan(300);
	});

	it("waits for the calls in flight, and for those that follow within settleMs", async () => {
		discord = await FakeDiscord.start();
		const d = discord;
		const mark = d.mark();
		const start = Date.now();
		d.latency.set({ restMs: 150 });
		// a call now, in flight until 150 ms; one more at 200 ms, in flight until 350 ms
		void get(d);
		setTimeout(() => void get(d), 200);
		await waitForBot(d, { settleMs: 100 });
		expect(d.calls.length - mark).toBe(2);
		expect(Date.now() - start).toBeGreaterThanOrEqual(340);
	});

	it("gives up after maxMs", async () => {
		discord = await FakeDiscord.start();
		const d = discord;
		const timer = setInterval(() => void get(d), 30);
		try {
			const r = await waitForBot(d, { settleMs: 100, maxMs: 300 });
			expect(r.timedOut).toBe(true);
		} finally {
			clearInterval(timer);
		}
	});
});

describe("channel names in flows", () => {
	it("* matches any text; everything else is literal", () => {
		const re = namePattern("ticket-*.log");
		expect(re.test("ticket-42.log")).toBe(true);
		expect(re.test("ticket-.log")).toBe(true);
		expect(re.test("ticket-42xlog")).toBe(false);
		expect(re.test("a-ticket-42.log")).toBe(false);
	});
});

describe("matching a message's text", () => {
	let discord: FakeDiscord | undefined;
	afterEach(async () => {
		await discord?.stop();
		discord = undefined;
	});

	/** #general with one message from the owner that mentions the member. */
	async function session(): Promise<FlowSession> {
		discord = await FakeDiscord.start();
		const s = new FlowSession(discord, {
			users: [{ name: "owner", owner: true }, { name: "member" }],
			channels: [{ name: "general" }],
			messages: [
				{ in: "general", from: "owner", content: "hi {member}" },
			],
		});
		await s.start();
		return s;
	}

	it("a template in an expect's `contains` matches as the transcript shows it", async () => {
		const s = await session();
		expect(s.transcript("general")).toContain("hi @member");
		const ok = await s.run({
			as: "owner",
			in: "general",
			expect: { last: { contains: "hi {member}" } },
		});
		expect(ok.ok).toBe(true);
		const missed = await s.run({
			expect: { last: { contains: "bye {member}" } },
		});
		expect(missed.error).toMatch(/it doesn't contain "bye @member"/);
	});

	it("a template in a step's `on.contains` finds the message", async () => {
		const s = await session();
		const r = await s.run({
			as: "owner",
			in: "general",
			react: "👍",
			on: { contains: "hi {member}" },
		});
		expect(r.ok).toBe(true);
		expect(s.transcript("general")).toContain("👍 1");
	});
});

describe("templates in a step's text", () => {
	let discord: FakeDiscord | undefined;
	afterEach(async () => {
		await discord?.stop();
		discord = undefined;
	});

	it("{:emoji:} is the world's custom emoji, not a member's name", async () => {
		discord = await FakeDiscord.start();
		const s = new FlowSession(discord, {
			users: [{ name: "owner", owner: true }],
			emojis: ["pog"],
		});
		await s.start();
		const pog = s.emojis.get("pog")!;
		expect(s.expand("{:pog:} {owner}")).toBe(
			`<:pog:${pog.id}> <@${s.user("owner").id}>`,
		);
		// an emoji the world doesn't have stays as it is
		expect(s.expand("{:nope:}")).toBe("{:nope:}");
	});
});

describe("a button's text and a flow text as typed", () => {
	it("buttonText: emoji then label", () => {
		const b = (emoji?: Component["emoji"], label?: string): Component => ({
			type: 2,
			...(emoji && { emoji }),
			...(label !== undefined && { label }),
		});
		expect([
			buttonText(b(undefined, "Go")),
			buttonText(b({ name: "🎲" }, "Roll")),
			buttonText(b({ id: "5", name: "party" }, "")),
			buttonText(b({ id: "5" })),
		]).toEqual(["Go", "🎲 Roll", ":party:", ":undefined:"]);
	});
	it("typed: channels, roles, users and their ids", () => {
		const known: Names = {
			"1": { kind: "channel", name: "welcome" },
			"2": { kind: "role", name: "mods" },
			"3": { kind: "user", name: "member" },
		};
		expect(
			typed(
				"{#welcome} {@mods} {member} {stranger} {#welcome.id} {@mods.id} {member.id}",
				known,
			),
		).toBe("#welcome @mods @member {stranger} 1 2 3");
	});
	it("typed writes an emoji template as :name:", () => {
		expect(typed("{:wave:}")).toBe(":wave:");
	});
});

describe("mentionSigil", () => {
	it("# for a channel option, @ for a user, role or mentionable, else nothing", () => {
		expect(mentionSigil(OPTION.CHANNEL)).toBe("#");
		for (const t of [OPTION.USER, OPTION.ROLE, OPTION.MENTIONABLE])
			expect(mentionSigil(t)).toBe("@");
		expect(mentionSigil(OPTION.STRING)).toBe("");
		expect(mentionSigil(undefined)).toBe("");
	});
});
