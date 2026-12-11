// What the message tools share: the permission checks on a linked message, the editor
// modals and the source file.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	fail,
	message,
	modal,
	openModal,
	raw,
	reply,
	route,
	type Ctx,
	type FetchedMessage,
	type Response,
} from "../../framework";

/** Discord's limit for a text input in a modal. */
export const MODAL_TEXT_MAX = 4000;
/** Discord's limit for a message's content. */
export const MESSAGE_CONTENT_MAX = 2000;

export function messageUrl(ctx: Ctx, m: FetchedMessage): string {
	return `https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${m.channelId}/${m.id}`;
}

/**
 * The user's permissions in `m`'s channel; none if it isn't a channel of this server (a
 * button or modal's custom_id can name any channel, and the user's roles are this server's:
 * permissionsFor gives nothing for another server's channel).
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
 * modal is sent (they may have changed, and anyone can send a modal by hand).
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
		const text = value ?? "";
		if (text.length > MESSAGE_CONTENT_MAX)
			return fail(
				`I can't edit in more than ${MESSAGE_CONTENT_MAX} characters (that's ${text.length}).`,
			);
		await ctx.discord.editText(m.channelId, m.id, raw(text));
		return reply(raw("Edited!"), {
			visibility: "private",
			tone: "success",
		});
	},
});

/** The Edit modal, with the message's text. Permissions are checked by the caller. */
export function editor(m: FetchedMessage): Response {
	if (m.content.length > MODAL_TEXT_MAX)
		return fail(
			`That message has ${m.content.length} characters, more than the editor holds (${MODAL_TEXT_MAX}).`,
		);
	return openModal(
		modal({
			title: "Edit message",
			customId: editRoute.id(m.channelId, m.id),
			fields: [
				{
					label: "Message",
					key: "value",
					style: "paragraph",
					minLength: 1,
					maxLength: MODAL_TEXT_MAX,
					required: true,
					value: m.content || undefined,
				},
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
