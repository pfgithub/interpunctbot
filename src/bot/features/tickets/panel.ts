// `/ticket` opens a private panel of the ticket settings.
//
// The panel says whether tickets work and what's missing, then has every setting on one
// card: the category (a menu of categories, with what's wrong with its permissions in
// plain words), the staff role pinged when a member first writes, the transcripts (a
// channel, a forum with a post per ticket, or both: one menu), when to close tickets nobody
// writes in (only unwritten ones, or any quiet one), the welcome message and a question
// members answer in a form before their ticket opens. "Post the button" asks, in a form, where to
// post it and what it says; "Open a test ticket" opens one for whoever pressed it.
//
// Nobody has a ticket category or a transcripts channel lying around before they set up
// tickets, so the panel makes them: a category only the staff and the bot can see, and a
// transcripts channel in it. "Fix it" sets a category's permissions the way tickets need
// them, and choosing staff lets them see the category.
//
// The closing settings are one closed part whose description gives their values. Rare and
// dangerous actions (Turn tickets off, and stopping what older servers have) are in a ⋯ menu
// beside Post the button and Open a test ticket.
//
// Servers set up before the panel may have an invitation (a message whose reactions open
// tickets) and a logs channel: the panel says they still work, under its status, and the
// menu's Stop items (then Turn back on) switch each off.

import { keysOf } from "../../../lib/safekeys";
import { openSettings } from "../settings";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	areaHeader,
	channelMention,
	joinText,
	userMarkdown,
	userPlain,
	type Catalog,
	Plain,
	type Text,
	type SettingsArea,
	ACCENT,
	asksSkipped,
	button,
	channelSelect,
	collapsible,
	command,
	type Command,
	container,
	fitsLimits,
	type MenuItem,
	overflowMenu,
	designGist,
	designLayout,
	type Design,
	element,
	ownRowsAs,
	postedDesign,
	type GuildCtx,
	type InServer,
	layout,
	message,
	readBox,
	readBoxAsTyped,
	reply,
	type Response,
	roleSelect,
	row,
	type Row,
	section,
	select,
	textBlock,
	type Update,
	presserCantManage,
	presserCantPostIn,
	warning,
} from "../../framework";
import type { ChannelId } from "../../../lib/snowflake";
import { vetMentions, vetStoredText } from "./stored-text";
import {
	postForm,
	questionForm,
	welcomeForm,
	WELCOME_BLOCKS,
	type Posted,
} from "./forms";
import {
	quoted,
	staffPingText,
	welcomeAdded,
	welcomeProblem,
} from "./messages";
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
	botLacks,
	categoryProblem,
	createChannel,
	forumProblem,
	setStaffAccess,
	staffRoles,
	ticketOverwrites,
	transcriptsProblem,
	waitForGuildState,
	wasRefused,
	type Made,
} from "./category";
import { DAY, HOUR, MINUTE } from "../../../lib/time-units";
import { markdownOf } from "../../framework";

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

export type Msg =
	| { t: "settings" }
	| { t: "make"; what: Made }
	| { t: "fix" }
	| { t: "set"; part: Part; values: string[] }
	| { t: "welcome" }
	| { t: "question" }
	| { t: "post" }
	| { t: "test" }
	| { t: "off" }
	| { t: "toggle"; what: Older };

/** What servers set up before the panel may have: the invitation, the logs channel. */
type Older = "invitation" | "logs";
const OLDER_TAG = { invitation: "i", logs: "l" } as const;

const CLOSE_AFTER = [HOUR, 6 * HOUR, DAY, 3 * DAY, 7 * DAY];
/** how long a closed ticket's channel stays: the first is the default */
const DELETE_AFTER = [DEFAULT_DELETE_AFTER_MS, 5 * MINUTE, HOUR, DAY];

const NEVER = "never";
/** before an autoclose time in its menu: any quiet ticket (without: only unwritten ones) */
const QUIET = "q";
const CREATOR_CLOSES = "creator";
const DM_ON_CLOSE = "dm";

/** Tickets work once there's a category and a way to open one. */
function readiness(
	ctx: GuildCtx,
	config: TicketConfig,
): { ok: boolean; text: Text } {
	const said = ctx.t.tickets.panel;
	if (!config.category) return { ok: false, text: said.notSetUp };
	if (categoryProblem(ctx, config.category))
		return { ok: false, text: said.fixCategory };
	if (config.button)
		return {
			ok: true,
			text: said.readyButton(
				messageUrl(ctx, config.button),
				channelMention(config.button.channel),
			),
		};
	if (config.invitation && !config.invitationStopped)
		return {
			ok: true,
			text: said.readyReactions(
				channelMention(config.invitation.channel),
			),
		};
	return { ok: false, text: said.almostReady };
}

/** A message's link, to jump to it. */
const messageUrl = (
	ctx: GuildCtx,
	m: { channel: string; message: string },
): string =>
	`https://discord.com/channels/${ctx.guild.id}/${m.channel}/${m.message}`;

// ---------------------------------------------------------------- the panel

/**
 * The category menu, then an offer to make one, or what's wrong with it (`problem`, from
 * categoryProblem) and Fix it.
 */
function categoryBlocks(
	config: State,
	ctx: GuildCtx,
	problem: Text | undefined,
) {
	const said = ctx.t.tickets.panel;
	return [
		textBlock(said.categoryHeading),
		row<Msg>(
			channelSelect<Msg>({
				placeholder: said.chooseCategory,
				defaults: config.category ? [config.category] : [],
				channelTypes: [ChannelType.GuildCategory],
				on: { t: "set", part: "category", values: [] },
			}),
		),
		...(!config.category || !ctx.guilds.channel(config.category)
			? [
					section<Msg>(
						// a deleted category: why, then the same offer
						[said.makeCategory(problem)],
						button({
							label: said.makeOne,
							emoji: "✨",
							style: "primary",
							on: { t: "make", what: "category" },
						}),
					),
				]
			: problem
				? [
						section<Msg>(
							[problem],
							button({
								label: said.fixIt,
								emoji: "🔧",
								style: "primary",
								on: { t: "fix" },
							}),
						),
					]
				: []),
	];
}

/**
 * The transcripts menu (a channel, a forum, or one of each), then what's wrong with either (`problem`,
 * `forumTrouble`) or an offer to make a channel (not when `compact`).
 */
function transcriptsBlocks(
	t: Catalog,
	config: State,
	problem: Text | undefined,
	forumTrouble: Text | undefined,
	compact: boolean,
) {
	const said = t.tickets.panel;
	return [
		textBlock(said.transcriptsHeading),
		// a text channel, a forum, or one of each
		row<Msg>(
			channelSelect<Msg>({
				placeholder: said.noTranscripts,
				min: 0,
				max: 2,
				defaults: [
					...(config.transcripts ? [config.transcripts] : []),
					...(config.transcriptsForum
						? [config.transcriptsForum]
						: []),
				],
				channelTypes: [ChannelType.GuildText, ChannelType.GuildForum],
				on: { t: "set", part: "transcripts", values: [] },
			}),
		),
		...(problem || forumTrouble
			? [
					textBlock(
						joinText(
							[problem, forumTrouble].filter(
								(p) => p !== undefined,
							),
							"\n",
						),
					),
				]
			: !config.transcripts && config.category && !compact
				? [
						section<Msg>(
							[said.makeTranscripts],
							button({
								label: said.makeOne,
								emoji: "✨",
								on: { t: "make", what: "transcripts" },
							}),
						),
					]
				: []),
	];
}

/**
 * When tickets close by themselves, and what happens when one closes: one closed part,
 * read once and then skipped, whose description gives the values.
 */
function closingPart(t: Catalog, config: State) {
	const said = t.tickets.panel;
	const duration = t.framework.format.duration;
	const close = config.autoclose;
	const deleteAfter = deleteAfterMs(config);
	const deleteTimes = DELETE_AFTER.includes(deleteAfter)
		? DELETE_AFTER
		: [...DELETE_AFTER, deleteAfter].sort((a, b) => a - b);
	const closeTimes =
		close === undefined || CLOSE_AFTER.includes(close)
			? CLOSE_AFTER
			: [...CLOSE_AFTER, close].sort((a, b) => a - b);
	return collapsible<Msg>({
		label: said.closingPart,
		description: said.closingValues(
			close === undefined
				? said.never
				: config.autocloseInactive
					? said.quietAfter(duration(close))
					: said.unwrittenAfter(duration(close)),
			duration(deleteAfter),
			!config.creatorCannotClose,
			!!config.dmOnClose,
		),
		blocks: [
			textBlock(said.autocloseHeading),
			row<Msg>(
				select<Msg>({
					placeholder: said.never,
					options: [
						{
							label: said.never,
							value: NEVER,
							default: close === undefined,
						},
						// each time twice: for tickets never written in, and for any quiet one
						...closeTimes.map((ms) => ({
							label: said.after(duration(ms)),
							value: String(ms),
							description: said.onlyUnwrittenAbout,
							default: ms === close && !config.autocloseInactive,
						})),
						...closeTimes.map((ms) => ({
							label: said.quietAfter(duration(ms)),
							value: QUIET + String(ms),
							description: said.quietAbout,
							default: ms === close && !!config.autocloseInactive,
						})),
					],
					on: { t: "set", part: "autoclose", values: [] },
				}),
			),
			// the part's label heads these two: their options say what they do
			row<Msg>(
				select<Msg>({
					placeholder: said.deleteAfterMinute,
					options: deleteTimes.map((ms) => ({
						label: said.deleteAfter(duration(ms)),
						value: String(ms),
						default: ms === deleteAfter,
					})),
					on: { t: "set", part: "deleteAfter", values: [] },
				}),
			),
			row<Msg>(
				select<Msg>({
					placeholder: said.closingNone,
					min: 0,
					max: 2,
					options: [
						{
							label: said.creatorCloses,
							value: CREATOR_CLOSES,
							description: said.creatorClosesAbout,
							default: !config.creatorCannotClose,
						},
						{
							label: said.dmOnClose,
							value: DM_ON_CLOSE,
							description: said.dmOnCloseAbout,
							default: !!config.dmOnClose,
						},
					],
					on: { t: "set", part: "closing", values: [] },
				}),
			),
		],
	});
}

/**
 * The welcome message and the question, each with its Edit button, and what keeps the
 * welcome message (`problem`, from welcomeProblem) from being posted.
 */
function messageBlocks(
	ctx: GuildCtx,
	config: State,
	problem: Text | undefined,
) {
	const said = ctx.t.tickets.panel;
	return [
		section<Msg>(
			[
				said.welcome(
					!!config.welcomeDesign,
					config.welcome
						? userMarkdown(quoted(config.welcome))
						: // what tickets start with: the server's words
							said.noWelcome(
								ctx.guildT.tickets.messages.defaultWelcome,
							),
				),
				...(problem ? [said.welcomeProblem(problem)] : []),
			],
			button({ label: said.edit, on: { t: "welcome" } }),
		),
		section<Msg>(
			[
				said.question(
					config.question
						? userMarkdown(quoted(config.question))
						: said.noQuestion,
				),
			],
			button({ label: said.edit, on: { t: "question" } }),
		),
	];
}

/**
 * What a server set up before the panel still has, under the status: the invitation members
 * react to, and the logs channel (each with its button in the action row).
 */
function olderLines(ctx: GuildCtx, config: State): Text[] {
	const said = ctx.t.tickets.panel;
	const { invitation, logsChannel } = config;
	return [
		...(invitation
			? [
					(config.invitationStopped
						? said.invitationStopped
						: said.invitation)(messageUrl(ctx, invitation)),
				]
			: []),
		...(logsChannel
			? [
					(config.logsStopped ? said.logsStopped : said.logs)(
						channelMention(logsChannel),
					),
				]
			: []),
	];
}

/** Stop (or Turn back on) for what olderLines shows, as items of the panel's ⋯ menu. */
function olderItems(t: Catalog, config: State): MenuItem<Msg>[] {
	const said = t.tickets.panel;
	return [
		...(config.invitation
			? [
					{
						label: config.invitationStopped
							? said.reactionsOn
							: said.reactionsOff,
						on: { t: "toggle", what: "invitation" } as const,
					},
				]
			: []),
		...(config.logsChannel
			? [
					{
						label: config.logsStopped ? said.logsOn : said.logsOff,
						on: { t: "toggle", what: "logs" } as const,
					},
				]
			: []),
	];
}

/**
 * Post the button and Open a test ticket (not while the category has a problem), then a ⋯
 * menu for the rare ones: stopping what a server set up before the panel, and Turn tickets
 * off (it still asks).
 */
function actionRow(
	t: Catalog,
	config: State,
	categoryTrouble: Text | undefined,
) {
	const said = t.tickets.panel;
	return row<Msg>(
		button({
			label: config.button ? said.changeButton : said.postButton,
			emoji: "📮",
			style: config.button ? "secondary" : "primary",
			disabled: !config.category,
			on: { t: "post" },
		}),
		button({
			label: said.testTicket,
			disabled: !config.category || !!categoryTrouble,
			on: { t: "test" },
		}),
		overflowMenu<Msg>({
			items: [
				...olderItems(t, config),
				{
					label: said.turnOff,
					danger: true,
					disabled: !config.category,
					on: { t: "off" },
				},
			],
		}),
	);
}

/**
 * The panel. `compact` leaves out the offer to make a transcripts channel (the menu above it
 * still picks one): for a panel that would pass Discord's 40 components otherwise.
 */
function build(config: State, ctx: GuildCtx, compact: boolean) {
	const s = readiness(ctx, config);
	const categoryTrouble = config.category
		? categoryProblem(ctx, config.category)
		: undefined;
	const transcriptsTrouble = config.transcripts
		? transcriptsProblem(ctx, config.transcripts)
		: undefined;
	const forumTrouble = config.transcriptsForum
		? forumProblem(ctx, config.transcriptsForum)
		: undefined;
	const welcomeTrouble = welcomeProblem(ctx.t, config, ctx.guildT);
	const unposted = config.unposted
		? unpostedLine(ctx, config.unposted)
		: undefined;
	return layout<Msg>([
		...areaHeader<Msg>(
			ctx.t,
			ticketsArea,
			{ t: "settings" },
			ctx.t.tickets.panel.status([s.text, ...olderLines(ctx, config)]),
		),
		container<Msg>(
			{
				accent:
					categoryTrouble ||
					transcriptsTrouble ||
					forumTrouble ||
					welcomeTrouble ||
					unposted
						? ACCENT.warning
						: s.ok
							? ACCENT.on
							: undefined,
			},
			[
				...categoryBlocks(config, ctx, categoryTrouble),
				textBlock(ctx.t.tickets.panel.staffHeading),
				row<Msg>(
					roleSelect<Msg>({
						placeholder: ctx.t.tickets.panel.nobodyPinged,
						min: 0,
						max: 5,
						defaults: staffRoles(config),
						on: { t: "set", part: "staff", values: [] },
					}),
				),
				...transcriptsBlocks(
					ctx.t,
					config,
					transcriptsTrouble,
					forumTrouble,
					compact,
				),
				closingPart(ctx.t, config),
				...messageBlocks(ctx, config, welcomeTrouble),
				...(unposted ? [textBlock(unposted)] : []),
			],
		),
		actionRow(ctx.t, config, categoryTrouble),
	]);
}

function render(config: State, ctx: GuildCtx) {
	const full = build(config, ctx, false);
	return fitsLimits(full) ? full : build(config, ctx, true);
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
	toggle: "x",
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

/** A refusal of the framework's (presserCantManage, presserCantPostIn) as a warning. */
const refusal = (ctx: GuildCtx, refused: Text) =>
	warning(ctx.t.framework.format.sentence(refused));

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
): Promise<Update<State, Msg>> {
	switch (part) {
		case "category": {
			const channel = ctx.input?.channels()[0];
			if (!channel) return {};
			// the panel sets its permissions: only for a category the presser manages
			const notYours = presserCantManage(ctx, channel);
			if (notYours) return { response: refusal(ctx, notYours) };
			return await saveConfig(ctx, (m) => void (m.category = channel));
		}
		case "transcripts": {
			// at most a text channel and a forum: the menu's types
			const chosen = ctx.input?.channels() ?? [];
			const isForum = (id: ChannelId) =>
				ctx.guilds.channel(id)?.type === ChannelType.GuildForum;
			const forums = chosen.filter(isForum);
			const channels = chosen.filter((id) => !isForum(id));
			if (forums.length > 1 || channels.length > 1)
				return { response: warning(ctx.t.tickets.panel.oneOfEach) };
			const [channel] = channels;
			const [forum] = forums;
			// every ticket's messages are copied there: only to a channel the presser
			// could post in themselves
			for (const id of chosen) {
				const notYours = presserCantPostIn(ctx, id);
				if (notYours) return { response: refusal(ctx, notYours) };
			}
			return await saveConfig(ctx, (m) => {
				if (channel) m.transcripts = channel;
				else delete m.transcripts;
				if (forum) m.transcriptsForum = forum;
				else delete m.transcriptsForum;
			});
		}
		case "staff": {
			// the staff are given the category: only by someone who manages it
			const notYours =
				state.category && ctx.guilds.channel(state.category)
					? presserCantManage(ctx, state.category)
					: undefined;
			if (notYours) return { response: refusal(ctx, notYours) };
			const roles = ctx.input?.roles() ?? [];
			const vetted = vetMentions(ctx, staffPingText(roles));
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
							ctx.t.tickets.panel.unpinged(
								joinText(vetted.warnings, "\n"),
							),
						]
					: []),
				...(seen ? [] : [ctx.t.tickets.category.cantMake]),
			];
			return warnings.length
				? { ...result, response: warning(joinText(warnings, "\n")) }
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
			const chosen = v[0] ?? NEVER;
			const quiet = chosen.startsWith(QUIET);
			const ms = Number(quiet ? chosen.slice(QUIET.length) : chosen);
			return await saveConfig(ctx, (m) => {
				if (quiet) m.autocloseInactive = true;
				else delete m.autocloseInactive;
				if (chosen !== NEVER && ms > 0) m.autoclose = ms;
				else delete m.autoclose;
			});
		}
	}
}

/**
 * The welcome message form: opens it, then vets and saves the text or design, as it was
 * typed even when it can't be posted (tickets then start with the default welcome).
 */
async function setWelcome(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, Msg>> {
	if (!ctx.input?.fields.has("welcome"))
		return { modal: welcomeForm(ctx.t, state) };
	// each of a design's texts is vetted like a plain message; a warning once
	const warnings = new Map<string, Text>();
	// saved as it was typed, whatever keeps it from being posted
	const box = readBoxAsTyped(
		ctx.t,
		ctx.input.text("welcome"),
		(t) => {
			const v = vetStoredText(ctx, t);
			v.warnings.forEach((w) => warnings.set(markdownOf(w), w));
			return v.text;
		},
		WELCOME_BLOCKS,
		welcomeAdded(ctx.guildT),
	);
	const mentions = box.text
		? vetStoredText(ctx, box.text).mentions
		: undefined;
	const result = await saveConfig(ctx, (m) => {
		m.welcome = box.text;
		m.welcomeMentions = mentions;
		if (box.design) m.welcomeDesign = box.design;
		else delete m.welcomeDesign;
	});
	const notes = [
		...warnings.values(),
		...(box.problem ? [ctx.t.tickets.panel.welcomeKept(box.problem)] : []),
	];
	return notes.length
		? { ...result, response: warning(joinText(notes, "\n")) }
		: result;
}

/** Make one: a new category or transcripts channel, saved as the setting. */
async function makeChannel(
	ctx: GuildCtx,
	state: State,
	what: Made,
): Promise<Update<State, Msg>> {
	const id = await createChannel(ctx, state, what);
	if (!id) return { response: warning(ctx.t.tickets.category.cantMake) };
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
): Promise<Update<State, Msg>> {
	const id = state.category;
	if (!id || !ctx.guilds.channel(id)) return {};
	const notYours = presserCantManage(ctx, id);
	if (notYours) return { response: refusal(ctx, notYours) };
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
			ctx.guildT.tickets.audit.fixed,
		);
		await waitForGuildState(() => !categoryProblem(ctx, id));
	} catch (e) {
		if (wasRefused(e, ctx, "fix category"))
			return { response: warning(ctx.t.tickets.category.cantMake) };
		throw e;
	}
	// the same state: shown again, with what guild state knows now
	return { state };
}

/** The question before a ticket opens: its form, then saves what was typed. */
async function setQuestion(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, Msg>> {
	if (!ctx.input?.fields.has("question"))
		return { modal: questionForm(ctx.t, state) };
	const q = ctx.input.text("question").trim();
	return await saveConfig(ctx, (m) => {
		if (q) m.question = q;
		else delete m.question;
	});
}

/** Turn tickets off asks first, privately, unless they said not to ask again. */
async function askToTurnOff(ctx: GuildCtx): Promise<Response> {
	if (await asksSkipped(ctx, DISABLE_ASK))
		return reply(await turnTicketsOff(ctx), {
			visibility: "private",
		});
	return await disableConfirmation.create(
		ctx,
		{ by: ctx.user.id, at: ctx.now() },
		{ visibility: "private" },
	);
}

/** Open a test ticket: one for the presser, and a private reply saying where. */
async function openTestTicket(ctx: GuildCtx): Promise<Update<State, Msg>> {
	const opened = await createTicket(ctx, {
		id: ctx.user.id,
		name: ctx.user.name,
	});
	const said = ctx.t.tickets.panel;
	return {
		state: await loadTicketConfig(ctx.guild.id),
		response: reply(
			"problem" in opened
				? opened.problem === "full"
					? said.testFull(CATEGORY_MAX)
					: said.testGone
				: opened.existing
					? said.testOpenAlready(channelMention(opened.channel))
					: said.testOpen(channelMention(opened.channel)),
			{ visibility: "private" },
		),
	};
}

/** The posted Open a ticket message as the form shows it: its text or design, and the label. */
async function postedButton(
	ctx: GuildCtx,
	config: State,
): Promise<Posted | undefined> {
	const at = config.button;
	const m = at && (await ctx.discord.fetchMessage(at.channel, at.message));
	if (!m) return undefined;
	const label = m.buttons
		?.flat()
		.find((b) => b.customId === createTicketButton.id())?.label;
	const common = label ? { label } : {};
	if (!m.layout)
		return { text: m.content.replaceAll("\u200b", "").trim(), ...common };
	const read = postedDesign(ctx.t, m);
	if (read instanceof Plain) return { text: "", ...common };
	const design = ownRowsAs(read, "open");
	return { text: designGist(design), design, ...common };
}

/** The Open a ticket form as it was last sent unposted, as the form shows it again. */
function unpostedForm(
	ctx: GuildCtx,
	u: NonNullable<TicketConfig["unposted"]>,
): Posted {
	const box = readBox(ctx.t, u.text, (t) => t, ["open"]);
	return {
		// a design code that doesn't read: the editor starts anew
		...("problem" in box ? { text: "" } : box),
		typed: u.text,
		label: u.label,
		...(u.channel ? { channel: u.channel } : {}),
	};
}

/**
 * The Open a ticket message typed in `text`, and why the presser can't post it in `channel`,
 * as sentences (none if they can).
 */
function readButtonMessage(
	ctx: GuildCtx,
	text: string,
	channel: ChannelId | undefined,
): { box: { text: string; design?: Design }; why: Text[] } {
	const box = readBoxAsTyped(ctx.t, text, (t) => t, ["open"]);
	const notYours = channel && presserCantPostIn(ctx, channel);
	const why = [
		...(box.problem ? [box.problem] : []),
		// the framework's sentence is without its full stop
		...(notYours ? [ctx.t.framework.format.sentence(notYours)] : []),
		...(channel && botLacks(ctx, channel, P.ViewChannel | P.SendMessages)
			? [ctx.t.tickets.panel.cantSend(channelMention(channel))]
			: []),
	];
	return { box, why };
}

/** The panel's line about the Open a ticket message the form couldn't post, and why. */
function unpostedLine(
	ctx: GuildCtx,
	u: NonNullable<TicketConfig["unposted"]>,
): Text {
	const { why } = readButtonMessage(ctx, u.text, u.channel);
	return ctx.t.tickets.panel.unposted(
		why.length ? joinText(why, " ") : undefined,
	);
}

/**
 * The Open a ticket message: its form, then posts it with the bot's button. Posted again in
 * the channel it's in, the message there changes in place (a fancy one becoming plain is
 * posted anew, the old one deleted: Discord can't make it plain again). A message that can't
 * be posted is kept as it was typed (`unposted`), and the form opens with it next time.
 */
async function postButton(
	ctx: GuildCtx,
	state: State,
): Promise<Update<State, Msg>> {
	if (!ctx.input?.fields.has("label"))
		return {
			modal: postForm(
				ctx.t,
				state,
				state.unposted
					? unpostedForm(ctx, state.unposted)
					: await postedButton(ctx, state),
			),
		};
	// the channel menu's value
	const channel = ctx.input.channels("channel")[0];
	if (!channel) return {};
	const typedText = ctx.input.text("text");
	const typedLabel = ctx.input.text("label");
	const { box, why } = readButtonMessage(ctx, typedText, channel);
	if (why.length) {
		const result = await saveConfig(ctx, (m) => {
			m.unposted = { text: typedText, label: typedLabel, channel };
		});
		return {
			...result,
			response: warning(
				ctx.t.tickets.panel.notPosted(joinText(why, " ")),
			),
		};
	}
	// posted for everyone: the server's words when the box is empty
	const label = typedLabel.trim()
		? userPlain(typedLabel.trim())
		: ctx.guildT.tickets.forms.post.label;
	// the button is the bot's, under the text or where the design puts it
	const open: Row<never> = [
		button({
			label,
			emoji: "🎫",
			style: "primary",
			customId: createTicketButton.id(),
		}),
	];
	const view = box.design
		? designLayout(box.design, (t) => userMarkdown(t), {
				open: [row(...open)],
			})
		: message(userMarkdown(box.text || "​"), [open]);
	const old = state.button;
	const was =
		old && (await ctx.discord.fetchMessage(old.channel, old.message));
	const here = old?.channel === channel;
	if (old && was && here && (!was.layout || box.design)) {
		await ctx.discord.edit(channel, old.message, view);
		return await saveConfig(ctx, (m) => void delete m.unposted);
	}
	const posted = await ctx.discord.send(channel, view);
	if (old && was && here)
		await ctx.discord.deleteMessages(channel, [old.message]);
	const result = await saveConfig(ctx, (m) => {
		m.button = { channel, message: posted.id };
		delete m.unposted;
	});
	// the one posted before keeps working
	return old && was && !here
		? {
				...result,
				response: reply(
					ctx.t.tickets.panel.postedToo(
						channelMention(channel),
						channelMention(old.channel),
						messageUrl(ctx, old),
					),
					{ visibility: "private" },
				),
			}
		: result;
}

export const ticketPanel = element<State, Msg, InServer>({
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
				: msg.t === "toggle"
					? [TAG.toggle, OLDER_TAG[msg.what]]
					: [TAG[msg.t]],
	decode([tag, a, ...rest]): Msg | undefined {
		if (tag === TAG.toggle) {
			const what = keysOf(OLDER_TAG).find((k) => OLDER_TAG[k] === a);
			return what ? { t: "toggle", what } : undefined;
		}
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
			case "toggle":
				return await saveConfig(ctx, (m) => {
					const key =
						msg.what === "invitation"
							? "invitationStopped"
							: "logsStopped";
					if (m[key]) delete m[key];
					else m[key] = true;
				});
		}
	},
});

export const ticketCommand: Command = command({
	name: TICKET_COMMAND.text,
	docs: {
		// the guide is /help/ticket
		path: "/help/ticket/panel",
		description: (t) => t.tickets.panel.description,
		examples: [],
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

async function ticketsSummary(ctx: GuildCtx): Promise<Plain> {
	const config = await loadTicketConfig(ctx.guild.id);
	const said = ctx.t.tickets.panel;
	return config.category
		? said.summaryOn(markdownOf(channelMention(config.category)))
		: said.summaryOff;
}

/** Its part of /settings. */
export const ticketsArea: SettingsArea = {
	id: "tickets",
	tag: "t",
	icon: "🎫",
	name: (t) => t.tickets.panel.area.name,
	order: 20,
	open: ticketsPage,
	summary: ticketsSummary,
	requires: MANAGES_TICKETS,
};
