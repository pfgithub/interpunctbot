// What the message tools share: the permission checks on a linked message, the editor
// modals and the source file.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	designCode,
	designHint,
	designLayout,
	designSize,
	fail,
	isDesignCode,
	labelled,
	message,
	messageUrl,
	modal,
	modalText,
	openModal,
	postedDesign,
	raw,
	readDesignCode,
	reply,
	route,
	row,
	starterDesign,
	textBlock,
	textInput,
	type Button,
	type Ctx,
	type Design,
	type FetchedMessage,
	type Response,
} from "../../framework";

/** Discord's limit for the components of a fancy message. */
const MAX_COMPONENTS = 40;

const STYLES = {
	1: "primary",
	2: "secondary",
	3: "success",
	4: "danger",
} as const;

/**
 * The rows that stay under a design put on `m`: on a plain message all of its buttons, on a
 * fancy one the bot's own (its link buttons are in the design). Undefined if it has a menu,
 * which can't be read back to keep.
 */
function keptRows(m: FetchedMessage): Button<never>[][] | undefined {
	const rows = m.buttons ?? [];
	// a row of a menu reads as a row with no buttons
	if (rows.some((r) => r.length === 0)) return undefined;
	return rows
		.filter((r) => !m.layout || r.some((b) => b.url === undefined))
		.map((r) =>
			r.map((b): Button<never> => {
				const common = {
					type: "button" as const,
					...(b.label ? { label: b.label } : {}),
					...(b.emoji ? { emoji: b.emoji } : {}),
				};
				return b.url !== undefined
					? { ...common, url: b.url }
					: {
							...common,
							style: STYLES[b.style as 1] ?? "secondary",
							customId: b.customId ?? "NONE",
						};
			}),
		);
}

/** Discord's limit for a text input in a modal. */
export const MODAL_TEXT_MAX = 4000;
/** Discord's limit for a message's content. */
export const MESSAGE_CONTENT_MAX = 2000;

/**
 * The user's permissions in `m`'s channel; none if it isn't a channel of this server
 * (permissionsFor gives nothing for another server's channel).
 */
function permsIn(ctx: Ctx, m: FetchedMessage): bigint {
	const guildId = ctx.guild?.id;
	if (guildId === undefined) return 0n;
	return (
		ctx.guilds.permissionsFor(
			guildId,
			m.channelId,
			ctx.user.id,
			ctx.user.roles,
		) ?? 0n
	);
}

/** The message is the bot's and the user has Manage Messages in its channel. */
export function canEdit(ctx: Ctx, m: FetchedMessage): boolean {
	return (
		m.authorId === ctx.guilds.botUserId &&
		(permsIn(ctx, m) & P.ManageMessages) !== 0n
	);
}

/** Why the user can't edit `m`, or undefined if they can. */
export function cannotEdit(ctx: Ctx, m: FetchedMessage): Response | undefined {
	if (m.authorId !== ctx.guilds.botUserId)
		return fail(
			raw(
				`The message you linked was sent by <@${m.authorId}>, but I can only edit my own messages.`,
			),
		);
	if ((permsIn(ctx, m) & P.ManageMessages) === 0n)
		return fail(
			raw(
				`You need permission to Manage Messages in <#${m.channelId}> in order to edit my message.`,
			),
		);
	return undefined;
}

/** The user can read `m`'s channel and its history. */
export function canReadSource(ctx: Ctx, m: FetchedMessage): boolean {
	const need = P.ViewChannel | P.ReadMessageHistory;
	return (permsIn(ctx, m) & need) === need;
}

export function cannotReadSource(
	ctx: Ctx,
	m: FetchedMessage,
): Response | undefined {
	if (canReadSource(ctx, m)) return undefined;
	return fail(
		raw(
			`You need permission to Read Messages + Read Message History in <#${m.channelId}> in order to view the message source..`,
		),
	);
}

/** The source markdown as a file: privately from a slash command or button, else in the channel. */
export function source(ctx: Ctx, m: FetchedMessage): Response {
	return reply(
		{
			text: raw("Message source:"),
			files: [
				{
					name: "source.md",
					data: Buffer.from(m.content, "utf-8"),
					contentType: "text/markdown",
				},
			],
		},
		{ visibility: ctx.surface === "text" ? "public" : "private" },
	);
}

/**
 * The Edit button and modal (`EDITMSG|<channel>|<message>`); the modal's text comes after.
 * Permissions are checked on the message when the button is pressed and again when the
 * modal is sent (they may have changed).
 */
export const editRoute = route({
	prefix: "EDITMSG",
	parse: ([channelId = "", messageId = "", value]) => ({
		channelId,
		messageId,
		value,
	}),
	async handle(ctx, { channelId, messageId, value }) {
		const m =
			channelId && messageId
				? await ctx.discord.fetchMessage(channelId, messageId)
				: undefined;
		if (!m) return fail("I can't find that message any more.");
		const refused = cannotEdit(ctx, m);
		if (refused) return refused;
		if (ctx.surface !== "modal") return editor(m);
		const text = ctx.input?.text("value") ?? value ?? "";
		const kept = keptRows(m);
		if (isDesignCode(text) || m.layout) {
			// a fancy message can't go back to plain: plain text goes in a layout
			const design = isDesignCode(text)
				? readDesignCode(text)
				: undefined;
			if (typeof design === "string") return fail(raw(design));
			if (!kept)
				return fail(
					m.layout
						? "That message has a menu of mine, which I can't keep if I change the message."
						: "That message has a menu of mine, which can't go under a design. Its text can still change: type plain text.",
				);
			const size =
				(design ? designSize(design) : 1) +
				kept.reduce((n, r) => n + 1 + r.length, 0);
			if (size > MAX_COMPONENTS)
				return fail(
					"That design and my buttons on the message are too many parts for one message. Make the design smaller.",
				);
			await ctx.discord.edit(m.channelId, m.id, {
				layout: [
					...(design
						? designLayout(design, (t) => raw(t)).layout
						: [textBlock(raw(text))]),
					...kept.map((r) => row(...r)),
				],
			});
		} else {
			if (text.length > MESSAGE_CONTENT_MAX)
				return fail(
					`I can't edit in more than ${MESSAGE_CONTENT_MAX} characters (that's ${text.length}).`,
				);
			// a plain message keeps its buttons as they are
			await ctx.discord.editText(m.channelId, m.id, raw(text));
		}
		return reply(raw("Edited!"), {
			visibility: "private",
			tone: "success",
		});
	},
});

/**
 * The Edit modal, with the message's text, or its design code if it's a fancy message;
 * the editor on the website makes a message fancy. Permissions are checked by the caller.
 */
export function editor(m: FetchedMessage): Response {
	let value: string;
	let design: Design;
	if (m.layout) {
		// the bot's own rows (role buttons, Close) stay as they are: they aren't in the code
		const d = postedDesign(m.layout);
		if (typeof d === "string")
			return fail(raw(`I can't open that message as a design: ${d}`));
		design = d;
		value = designCode(d);
	} else {
		if (m.content.length > MODAL_TEXT_MAX)
			return fail(
				`That message has ${m.content.length} characters, more than the editor holds (${MODAL_TEXT_MAX}).`,
			);
		design = starterDesign(m.content);
		value = m.content;
	}
	return openModal(
		modal({
			title: "Edit message",
			customId: editRoute.id(m.channelId, m.id),
			items: [
				labelled({
					label: "Message",
					description: "Text, or a design code from the website.",
					key: "value",
					input: textInput({
						style: "paragraph",
						minLength: 1,
						maxLength: MODAL_TEXT_MAX,
						required: true,
						...(value && value.length <= MODAL_TEXT_MAX
							? { value }
							: {}),
					}),
				}),
				modalText(raw(designHint(m.content, design))),
			],
		}),
	);
}

/**
 * editmsg/updatemsg as text commands: a button that opens the editor (modals only open
 * from an interaction).
 */
export function offerEditor(ctx: Ctx, m: FetchedMessage, note = ""): Response {
	return reply(
		message(raw(`${note}Press **Edit** to edit ${messageUrl(ctx, m)}`), [
			[
				button({
					label: "Edit",
					style: "primary",
					customId: editRoute.id(m.channelId, m.id),
				}),
			],
		]),
	);
}
