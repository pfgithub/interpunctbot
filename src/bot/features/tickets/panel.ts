// `/ticket` opens a private panel of the ticket settings.
//
// The panel says whether tickets work and what's missing, then has every setting on one
// card: the category (a menu of categories, with what's wrong with its permissions in
// plain words), the staff role pinged when a member first writes, the transcripts channel,
// when to close tickets nobody wrote in, the welcome message and a question members
// answer in a form before their ticket opens. "Post the button" asks, in a form, where to
// post it and what it says; "Open a test ticket" opens one for whoever pressed it.
//
// Nobody has a ticket category or a transcripts channel lying around before they set up
// tickets, so the panel makes them: a category only the staff and the bot can see, and a
// transcripts channel in it. "Fix it" sets a category's permissions the way tickets need
// them, and choosing staff lets them see the category.

import { keysOf } from "../../../lib/safekeys";
import { openSettings } from "../settings";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import {
	type SettingsArea,
	ACCENT,
	asksSkipped,
	boxValue,
	button,
	channelSelect,
	command,
	type Command,
	container,
	designHint,
	designLayout,
	element,
	type GuildCtx,
	type InServer,
	labelled,
	layout,
	message,
	modal,
	modalText,
	raw,
	readBox,
	reply,
	type Response,
	roleSelect,
	row,
	type Row,
	section,
	select,
	separator,
	storedDesign,
	textBlock,
	textInput,
	type Update,
	presserCantManage,
	presserCantPostIn,
	tooLongToPost,
	warning,
} from "../../framework";
import { vetStoredText } from "./stored-text";
import { quoted, staffPingText, WELCOME_ADDED } from "./messages";
import { DEFAULT_DELETE_AFTER_MS, deleteAfterMs } from "./close";
import { CATEGORY_MAX, createTicket, createTicketButton } from "./create";
import { TICKET_COMMAND } from "./name";
import { DISABLE_ASK, disableConfirmation, turnTicketsOff } from "./disable";
import { MANAGES_TICKETS } from "./manages-tickets";
import {
	loadTicketConfig,
	TICKET_CONFIG,
	updateTicketConfig,
	type TicketConfig,
} from "./storage";
import {
	CANT_MAKE,
	botLacks,
	categoryProblem,
	createChannel,
	setStaffAccess,
	staffRoles,
	ticketOverwrites,
	transcriptsProblem,
	waitForGuildState,
	wasRefused,
	type Made,
} from "./category";

type State = TicketConfig;

/** The settings the panel's menus set, by their name in custom_ids. */
const PART_TAG = {
	category: "category",
	staff: "staff",
	transcripts: "transcripts",
	autoclose: "autoclose",
	// the name panels posted already carry
	deleteAfter: "deletetime",
	closing: "closing",
} as const;
type Part = keyof typeof PART_TAG;

type PanelPress =
	| { t: "settings" }
	| { t: "make"; what: Made }
	| { t: "fix" }
	| { t: "set"; part: Part; values: string[] }
	| { t: "welcome" }
	| { t: "question" }
	| { t: "post" }
	| { t: "test" }
	| { t: "off" };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const CLOSE_AFTER = [HOUR, 6 * HOUR, DAY, 3 * DAY, 7 * DAY];
/** how long a closed ticket's channel stays: the first is the default */
const DELETE_AFTER = [DEFAULT_DELETE_AFTER_MS, 5 * MINUTE, HOUR, DAY];

const NEVER = "never";
const CREATOR_CLOSES = "creator";
const DM_ON_CLOSE = "dm";

/** Tickets work once there's a category and a way to open one. */
function readiness(
	ctx: GuildCtx,
	config: TicketConfig,
): { ok: boolean; text: string } {
	if (!config.category)
		return { ok: false, text: "Not set up: choose a category." };
	if (categoryProblem(ctx, config.category))
		return {
			ok: false,
			text: "Members can't open tickets yet: fix the category.",
		};
	if (config.button)
		return {
			ok: true,
			text: `Ready: members open tickets with the button in <#${config.button.channel}>.`,
		};
	if (config.invitation)
		return {
			ok: true,
			text: `Ready: members open tickets by reacting in <#${config.invitation.channel}>.`,
		};
	return {
		ok: false,
		text: "Almost ready: post the button where members ask for help.",
	};
}

// ---------------------------------------------------------------- the panel

/**
 * The category menu, then an offer to make one, or what's wrong with it (`problem`, from
 * categoryProblem) and Fix it.
 */
function categoryBlocks(
	config: State,
	ctx: GuildCtx,
	problem: string | undefined,
) {
	return [
		textBlock(
			raw(
				"**Category**\n-# Each ticket is a channel in it that only the member and your staff can see.",
			),
		),
		row<PanelPress>(
			channelSelect<PanelPress>({
				placeholder: "Choose a category",
				defaults: config.category ? [config.category] : [],
				channelTypes: [ChannelType.GuildCategory],
				on: { t: "set", part: "category", values: [] },
			}),
		),
		...(!config.category || !ctx.guilds.channel(config.category)
			? [
					section<PanelPress>(
						[
							raw(
								// a deleted category: why, then the same offer
								(problem ? problem + "\n" : "") +
									"-# No category yet? I'll make one that only your staff and I can see.",
							),
						],
						button({
							label: "Make one",
							emoji: "✨",
							style: "primary",
							on: { t: "make", what: "category" },
						}),
					),
				]
			: problem
				? [
						section<PanelPress>(
							[raw(problem)],
							button({
								label: "Fix it",
								emoji: "🔧",
								style: "primary",
								on: { t: "fix" },
							}),
						),
					]
				: []),
	];
}

/** The transcripts menu, then what's wrong with the channel (`problem`) or an offer to make one. */
function transcriptsBlocks(config: State, problem: string | undefined) {
	return [
		textBlock(
			raw("**Transcripts**\n-# A copy of every message sent in tickets."),
		),
		row<PanelPress>(
			channelSelect<PanelPress>({
				placeholder: "No transcripts",
				min: 0,
				defaults: config.transcripts ? [config.transcripts] : [],
				channelTypes: [ChannelType.GuildText],
				on: { t: "set", part: "transcripts", values: [] },
			}),
		),
		...(problem
			? [textBlock(raw(problem))]
			: !config.transcripts && config.category
				? [
						section<PanelPress>(
							[
								raw(
									"-# No channel yet? I'll make one that only your staff and I can see.",
								),
							],
							button({
								label: "Make one",
								emoji: "✨",
								on: { t: "make", what: "transcripts" },
							}),
						),
					]
				: []),
	];
}

/** When tickets close by themselves, and what happens when one closes. */
function closingBlocks(config: State) {
	const close = config.autoclose;
	const deleteAfter = deleteAfterMs(config);
	const deleteTimes = DELETE_AFTER.includes(deleteAfter)
		? DELETE_AFTER
		: [...DELETE_AFTER, deleteAfter].sort((a, b) => a - b);
	const closeTimes =
		close === undefined || CLOSE_AFTER.includes(close)
			? CLOSE_AFTER
			: [...CLOSE_AFTER, close].sort((a, b) => a - b);
	return [
		textBlock(
			raw(
				"**Close tickets nobody wrote in**\n-# When the member never writes.",
			),
		),
		row<PanelPress>(
			select<PanelPress>({
				placeholder: "Never",
				options: [
					{
						label: "Never",
						value: NEVER,
						default: close === undefined,
					},
					...closeTimes.map((ms) => ({
						label: `After ${durationFormat(ms)}`,
						value: String(ms),
						default: ms === close,
					})),
				],
				on: { t: "set", part: "autoclose", values: [] },
			}),
		),
		textBlock(
			raw(
				"**When a ticket closes**\n-# Its channel is deleted after a while; what's written meanwhile still goes to the transcripts.",
			),
		),
		row<PanelPress>(
			select<PanelPress>({
				placeholder: "Delete it after a minute",
				options: deleteTimes.map((ms) => ({
					label: `Delete it after ${durationFormat(ms)}`,
					value: String(ms),
					default: ms === deleteAfter,
				})),
				on: { t: "set", part: "deleteAfter", values: [] },
			}),
		),
		row<PanelPress>(
			select<PanelPress>({
				placeholder: "Only staff close tickets, nobody is told",
				min: 0,
				max: 2,
				options: [
					{
						label: "Members can close their own ticket",
						value: CREATOR_CLOSES,
						description: "Even after writing in it",
						default: !config.creatorCannotClose,
					},
					{
						label: "Tell the member when it closes",
						value: DM_ON_CLOSE,
						description: "In a direct message, with who closed it",
						default: !!config.dmOnClose,
					},
				],
				on: { t: "set", part: "closing", values: [] },
			}),
		),
	];
}

/** The welcome message and the question, each with its Edit button. */
function messageBlocks(config: State) {
	return [
		section<PanelPress>(
			[
				raw(
					`**Welcome message**${config.welcomeDesign ? " ✨" : ""}\n${config.welcome ? quoted(config.welcome) : "-# None: tickets start with the member's mention only."}`,
				),
			],
			button({ label: "Edit", on: { t: "welcome" } }),
		),
		section<PanelPress>(
			[
				raw(
					`**Question before it opens**\n${config.question ? quoted(config.question) : "-# None: the ticket opens at once."}`,
				),
			],
			button({ label: "Edit", on: { t: "question" } }),
		),
	];
}

/**
 * Post the button, Open a test ticket (not while the category has a problem) and Turn
 * tickets off.
 */
function actionRow(config: State, categoryTrouble: string | undefined) {
	return row<PanelPress>(
		button({
			label: config.button ? "Post the button again" : "Post the button",
			emoji: "📮",
			style: config.button ? "secondary" : "primary",
			disabled: !config.category,
			on: { t: "post" },
		}),
		button({
			label: "Open a test ticket",
			disabled: !config.category || !!categoryTrouble,
			on: { t: "test" },
		}),
		button({
			label: "Turn tickets off",
			style: "danger",
			disabled: !config.category,
			on: { t: "off" },
		}),
	);
}

function render(config: State, ctx: GuildCtx) {
	const s = readiness(ctx, config);
	const categoryTrouble = config.category
		? categoryProblem(ctx, config.category)
		: undefined;
	const transcriptsTrouble = config.transcripts
		? transcriptsProblem(ctx, config.transcripts)
		: undefined;
	return layout<PanelPress>([
		row<PanelPress>(
			button({ label: "‹ All settings", on: { t: "settings" } }),
		),
		textBlock(raw(`## 🎫 Tickets\n-# ${s.text}`)),
		container<PanelPress>(
			{
				accent:
					categoryTrouble || transcriptsTrouble
						? ACCENT.warning
						: s.ok
							? ACCENT.on
							: undefined,
			},
			[
				...categoryBlocks(config, ctx, categoryTrouble),
				textBlock(
					raw(
						"**Staff**\n-# Pinged when the member first writes in their ticket.",
					),
				),
				row<PanelPress>(
					roleSelect<PanelPress>({
						placeholder: "Nobody is pinged",
						min: 0,
						max: 5,
						defaults: staffRoles(config),
						on: { t: "set", part: "staff", values: [] },
					}),
				),
				...transcriptsBlocks(config, transcriptsTrouble),
				...closingBlocks(config),
				separator(),
				...messageBlocks(config),
			],
		),
		actionRow(config, categoryTrouble),
	]);
}

// ---------------------------------------------------------------- forms

/** The bot's parts a welcome message's design can place. */
const WELCOME_BLOCKS = ["ticket", "rank"] as const;

function welcomeForm(config: TicketConfig) {
	const design = storedDesign(config.welcomeDesign);
	return modal<PanelPress>({
		title: "Welcome message",
		keepDraft: false,
		items: [
			labelled({
				label: "Welcome message",
				description:
					"Starts every ticket. {Name} is the member's name, {Mention} their mention. Or a design code.",
				key: "welcome",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: 4000,
					placeholder:
						"Thanks for reaching out! Staff will be with you soon.",
					...(config.welcome
						? { value: boxValue(config.welcome, design) }
						: {}),
				}),
			}),
			modalText(
				raw(
					designHint(
						config.welcome ||
							"Thanks for reaching out! Staff will be with you soon.",
						design,
						WELCOME_BLOCKS,
					),
				),
			),
		],
		on: { t: "welcome" },
	});
}

function questionForm(config: TicketConfig) {
	return modal<PanelPress>({
		title: "Question before it opens",
		keepDraft: false,
		items: [
			labelled({
				label: "Question",
				description:
					"Members answer it in a form; the answer starts their ticket. Empty: no question.",
				key: "question",
				input: textInput({
					required: false,
					maxLength: 45,
					placeholder: "What do you need help with?",
					...(config.question ? { value: config.question } : {}),
				}),
			}),
		],
		on: { t: "question" },
	});
}

const POST_TEXT =
	"**Need help?** Open a ticket: a private channel with the staff.";

function postForm(config: TicketConfig) {
	return modal<PanelPress>({
		title: "Post the button",
		keepDraft: false,
		items: [
			labelled({
				label: "Channel",
				description: "Where members ask for help.",
				key: "channel",
				input: {
					type: "channelSelect",
					channelTypes: [
						ChannelType.GuildText,
						ChannelType.GuildAnnouncement,
					],
					...(config.button
						? { defaults: [config.button.channel] }
						: {}),
				},
			}),
			labelled({
				label: "Message",
				description: "Text, or a design code from the website.",
				key: "text",
				input: textInput({
					style: "paragraph",
					maxLength: 4000,
					value: POST_TEXT,
				}),
			}),
			modalText(raw(designHint(POST_TEXT, undefined, ["open"]))),
			labelled({
				label: "Button",
				key: "label",
				input: textInput({ maxLength: 80, value: "Open a ticket" }),
			}),
		],
		on: { t: "post" },
	});
}

// ---------------------------------------------------------------- answering

const TAG = {
	settings: "a",
	make: "m",
	fix: "f",
	set: "v",
	welcome: "w",
	question: "q",
	post: "p",
	test: "t",
	off: "o",
} as const;
const PLAIN = [
	"settings",
	"fix",
	"welcome",
	"question",
	"post",
	"test",
	"off",
] as const;

/** Changes the server's ticket settings and shows them. */
async function saveConfig(
	ctx: GuildCtx,
	change: (config: TicketConfig) => void,
): Promise<{ state: State }> {
	return { state: await updateTicketConfig(ctx.guild.id, change) };
}

/** One of the panel's menus, saved at once. */
async function setPart(
	ctx: GuildCtx,
	state: State,
	part: Part,
	v: string[],
): Promise<Update<State, PanelPress>> {
	switch (part) {
		case "category": {
			const channel = ctx.input?.channels()[0];
			if (!channel) return {};
			// the panel sets its permissions: only for a category the presser manages
			const notYours = presserCantManage(ctx, channel);
			if (notYours) return { response: warning(notYours + ".") };
			return await saveConfig(ctx, (m) => void (m.category = channel));
		}
		case "transcripts": {
			const channel = ctx.input?.channels()[0];
			// every ticket's messages are copied there: only to a channel the presser
			// could post in themselves
			const notYours = channel && presserCantPostIn(ctx, channel);
			if (notYours) return { response: warning(notYours + ".") };
			return await saveConfig(ctx, (m) => {
				if (channel) m.transcripts = channel;
				else delete m.transcripts;
			});
		}
		case "staff": {
			// the staff are given the category: only by someone who manages it
			const notYours =
				state.category && ctx.guilds.channel(state.category)
					? presserCantManage(ctx, state.category)
					: undefined;
			if (notYours) return { response: warning(notYours + ".") };
			const roles = ctx.input?.roles() ?? [];
			const vetted = vetStoredText(
				ctx,
				staffPingText(roles),
				"the staff ping",
			);
			const result = await saveConfig(ctx, (m) => {
				// the staff's mentions take the place of an old ping text
				delete m.ping;
				if (v.length) {
					m.staff = roles;
					m.pingMentions = vetted.mentions;
				} else {
					delete m.staff;
					delete m.pingMentions;
				}
			});
			const removed = staffRoles(state).filter((r) => !roles.includes(r));
			const seen = await setStaffAccess(
				ctx,
				state.category,
				roles,
				removed,
			);
			const warnings = [
				...(vetted.warnings.length
					? [
							vetted.warnings.join("\n") +
								" Turn on **Allow anyone to @mention this role** in the role's settings.",
						]
					: []),
				...(seen ? [] : [CANT_MAKE]),
			];
			return warnings.length
				? { ...result, response: warning(warnings.join("\n")) }
				: result;
		}
		case "deleteAfter": {
			const ms = Number(v[0]);
			return await saveConfig(ctx, (m) => {
				if (ms > 0 && ms !== DEFAULT_DELETE_AFTER_MS)
					m.deleteAfter = ms;
				else delete m.deleteAfter;
			});
		}
		case "closing":
			return await saveConfig(ctx, (m) => {
				m.creatorCannotClose = !v.includes(CREATOR_CLOSES);
				m.dmOnClose = v.includes(DM_ON_CLOSE);
			});
		case "autoclose": {
			const ms = Number(v[0]);
			return await saveConfig(ctx, (m) => {
				if (v[0] && v[0] !== NEVER && ms > 0) m.autoclose = ms;
				else delete m.autoclose;
			});
		}
	}
}

/** The welcome message form: opens it, then vets and saves the text or design. */
async function setWelcome(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, PanelPress>> {
	if (!ctx.input?.fields.has("welcome")) return { modal: welcomeForm(state) };
	// each of a design's texts is vetted like a plain message
	const warnings = new Set<string>();
	const box = readBox(
		ctx.input.text("welcome"),
		(t) => {
			const v = vetStoredText(ctx, t, "the welcome message");
			v.warnings.forEach((w) => warnings.add(w));
			return v.text;
		},
		WELCOME_BLOCKS,
	);
	if ("problem" in box) return { response: warning(box.problem) };
	const tooLong = box.design
		? undefined
		: tooLongToPost(box.text, WELCOME_ADDED);
	if (tooLong) return { response: warning(tooLong) };
	const mentions = box.text
		? vetStoredText(ctx, box.text, "the welcome message").mentions
		: undefined;
	const result = await saveConfig(ctx, (m) => {
		m.welcome = box.text;
		m.welcomeMentions = mentions;
		if (box.design) m.welcomeDesign = box.design;
		else delete m.welcomeDesign;
	});
	return warnings.size
		? { ...result, response: warning([...warnings].join("\n")) }
		: result;
}

/** Make one: a new category or transcripts channel, saved as the setting. */
async function makeChannel(
	ctx: GuildCtx,
	state: State,
	what: Made,
): Promise<Update<State, PanelPress>> {
	const id = await createChannel(ctx, state, what);
	if (!id) return { response: warning(CANT_MAKE) };
	await waitForGuildState(() => !!ctx.guilds.channel(id));
	return await saveConfig(ctx, (m) => {
		if (what === "category") m.category = id;
		else m.transcripts = id;
	});
}

/** Fix it: sets the category's permissions to what tickets need. */
async function fixCategory(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, PanelPress>> {
	const id = state.category;
	if (!id || !ctx.guilds.channel(id)) return {};
	const notYours = presserCantManage(ctx, id);
	if (notYours) return { response: warning(notYours + ".") };
	try {
		await ctx.discord.editChannel(
			id,
			{
				overwrites: ticketOverwrites(
					ctx,
					ctx.guilds.overwrites(id) ?? [],
					staffRoles(state),
				),
			},
			"Ticket category permissions, from /ticket",
		);
		await waitForGuildState(() => !categoryProblem(ctx, id));
	} catch (e) {
		if (wasRefused(e, ctx, "fix category"))
			return { response: warning(CANT_MAKE) };
		throw e;
	}
	// the same state: shown again, with what guild state knows now
	return { state };
}

/** The question before a ticket opens: its form, then saves what was typed. */
async function setQuestion(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, PanelPress>> {
	if (!ctx.input?.fields.has("question"))
		return { modal: questionForm(state) };
	const q = ctx.input.text("question").trim();
	return await saveConfig(ctx, (m) => {
		if (q) m.question = q;
		else delete m.question;
	});
}

/** Turn tickets off asks first, privately, unless they said not to ask again. */
async function askToTurnOff(ctx: GuildCtx): Promise<Response> {
	if (await asksSkipped(ctx, DISABLE_ASK))
		return reply(raw(await turnTicketsOff(ctx)), {
			visibility: "private",
		});
	return await disableConfirmation.create(
		ctx,
		{ by: ctx.user.id, at: ctx.now() },
		{ visibility: "private" },
	);
}

/** Open a test ticket: one for the presser, and a private reply saying where. */
async function openTestTicket(
	ctx: GuildCtx,
): Promise<Update<State, PanelPress>> {
	const opened = await createTicket(
		ctx,
		{ id: ctx.user.id, name: ctx.user.name },
		"🧪",
	);
	return {
		state: await loadTicketConfig(ctx.guild.id),
		response: reply(
			raw(
				"problem" in opened
					? opened.problem === "full"
						? `I couldn't open a ticket: the category is full (Discord allows ${CATEGORY_MAX} channels in a category). Delete old tickets, or choose another category above.`
						: "I couldn't open a ticket: the category is gone. Choose another one above."
					: opened.existing
						? `You have a ticket open already: <#${opened.channel}>. Close it with its Close button to open a test one.`
						: `Your test ticket: <#${opened.channel}>. Close it with its Close button.`,
			),
			{ visibility: "private" },
		),
	};
}

/** The Open a ticket message: its form, then posts it with the bot's button. */
async function postButton(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, PanelPress>> {
	if (!ctx.input?.fields.has("label")) return { modal: postForm(state) };
	// the channel menu's value
	const channel = ctx.input.channels("channel")[0];
	const label = ctx.input.text("label").trim() || "Open a ticket";
	const box = readBox(ctx.input.text("text"), (t) => t, ["open"]);
	if ("problem" in box) return { response: warning(box.problem) };
	const tooLong = box.design ? undefined : tooLongToPost(box.text);
	if (tooLong) return { response: warning(tooLong) };
	if (!channel) return {};
	const notYours = presserCantPostIn(ctx, channel);
	if (notYours) return { response: warning(notYours + ".") };
	if (botLacks(ctx, channel, P.ViewChannel | P.SendMessages))
		return {
			response: warning(
				`I can't send messages in <#${channel}>. Give my role **View Channel** and **Send Messages** there, then post it again.`,
			),
		};
	// the button is the bot's, under the text or where the design puts it
	const open: Row<never> = [
		button({
			label,
			emoji: "🎫",
			style: "primary",
			customId: createTicketButton.id(),
		}),
	];
	const posted = await ctx.discord.send(
		channel,
		box.design
			? designLayout(box.design, (t) => raw(t), {
					open: [row(...open)],
				})
			: message(raw(box.text || "​"), [open]),
	);
	return await saveConfig(ctx, (m) => {
		m.button = { channel, message: posted.id };
	});
}

export const ticketPanel = element<State, PanelPress, InServer>({
	kind: "TICKETS",
	// the panel's state is the ticket settings, read through their check
	state: TICKET_CONFIG,
	home: (ctx) => loadTicketConfig(ctx.guild.id),
	openedBy: { slash: "ticket" },
	requires: MANAGES_TICKETS,
	encode: (msg) =>
		msg.t === "set"
			? [TAG.set, PART_TAG[msg.part]]
			: msg.t === "make"
				? [TAG.make, msg.what]
				: [TAG[msg.t]],
	decode([tag, a, ...rest]) {
		if (tag === TAG.make)
			return a === "category" || a === "transcripts"
				? { t: "make", what: a }
				: undefined;
		if (tag === TAG.set) {
			const p = keysOf(PART_TAG).find((k) => PART_TAG[k] === a);
			return p ? { t: "set", part: p, values: rest } : undefined;
		}
		const t = PLAIN.find((k) => TAG[k] === tag);
		return t ? { t } : undefined;
	},
	render,
	async update(state, msg, ctx) {
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "make":
				return await makeChannel(ctx, state, msg.what);
			case "fix":
				return await fixCategory(ctx, state);
			case "set":
				return await setPart(ctx, state, msg.part, msg.values);
			case "welcome":
				return await setWelcome(ctx, state);
			case "question":
				return await setQuestion(ctx, state);
			case "post":
				return state.category ? await postButton(ctx, state) : {};
			case "off":
				return { response: await askToTurnOff(ctx) };
			case "test":
				return state.category ? await openTestTicket(ctx) : {};
		}
	},
});

export const ticketCommand: Command = command({
	name: TICKET_COMMAND.text,
	docs: {
		// the guide is /help/ticket
		path: "/help/ticket/panel",
		description:
			"Set up tickets: a panel of every ticket setting, with a button to post where members open them.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
	},
	args: {},
	requires: MANAGES_TICKETS,
	async run(ctx) {
		return ticketPanel.create(ctx, await loadTicketConfig(ctx.guild.id), {
			visibility: "private",
		});
	},
});

/** /settings: the tickets page, in place of the pressed message. */
async function ticketsPage(ctx: GuildCtx): Promise<Response> {
	return ticketPanel.swapIn(ctx, await loadTicketConfig(ctx.guild.id));
}

async function ticketsSummary(ctx: GuildCtx): Promise<string> {
	const config = await loadTicketConfig(ctx.guild.id);
	return config.category ? `On, in <#${config.category}>` : "Off";
}

/** Its part of /settings. */
export const ticketsArea: SettingsArea = {
	id: "tickets",
	tag: "t",
	icon: "🎫",
	name: "Tickets",
	about: "Private channels for members to talk to staff.",
	order: 20,
	open: ticketsPage,
	summary: ticketsSummary,
	requires: MANAGES_TICKETS,
};
