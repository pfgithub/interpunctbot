// sendmsg (/msgs send), editmsg (/msgs edit), updatemsg and viewmsgsource (/msgs source):
// write or edit the bot's messages in Discord's editor, and read a message's markdown.

import {
	arg,
	button,
	command,
	fail,
	message,
	modal,
	openModal,
	raw,
	reply,
	route,
	type Command,
	type Ctx,
	type Response,
} from "../../framework";
import {
	MESSAGE_CONTENT_MAX,
	cannotEdit,
	cannotReadSource,
	editor,
	offerEditor,
	source,
} from "./common";

const CODES_GONE = "Message-creator codes are no longer supported. ";

/** The Write modal: one message, Discord's 2000 characters. */
function writer(): Response {
	return openModal(
		modal({
			title: "Send a message",
			customId: sendRoute.id(),
			fields: [
				{
					label: "Message",
					key: "value",
					style: "paragraph",
					minLength: 1,
					maxLength: MESSAGE_CONTENT_MAX,
					required: true,
				},
			],
		}),
	);
}

/**
 * The Write button and modal (`SENDMSG`); the modal's text comes after. Both need Manage
 * Messages in the channel, checked again on the modal: anyone can send one by hand.
 */
export const sendRoute = route({
	prefix: "SENDMSG",
	requires: { guild: true, runner: ["manage_messages_here"] },
	parse: ([value]) => ({ value }),
	async handle(ctx: Ctx, { value }) {
		if (ctx.surface !== "modal") return writer();
		const text = value ?? "";
		if (!text.trim()) return fail("The message is empty.");
		if (text.length > MESSAGE_CONTENT_MAX)
			return fail(
				`A message can have at most ${MESSAGE_CONTENT_MAX} characters (that's ${text.length}).`,
			);
		// never pings
		await ctx.discord.send(ctx.channelId, { text: raw(text) });
		return reply(raw("Sent!"), { visibility: "private", tone: "success" });
	},
});

const sendmsg = command({
	name: "sendmsg",
	slash: { name: "msgs send" },
	docs: {
		path: "/help/sendmsg",
		usage: "sendmsg",
		description:
			"Write a message in an editor, and {Interpunct} sends it in this channel.",
		examples: [],
	},
	args: {
		code: arg.textOnly(
			arg.words({ description: "An old message-creator code (ignored)" }),
		),
	},
	requires: { guild: true, runner: ["manage_messages_here"] },
	run(ctx, { code }) {
		if (ctx.surface !== "text") return writer();
		return reply(
			message(
				raw(
					(code ? CODES_GONE : "") +
						"Press **Write** to write your message; I'll send it in this channel.",
				),
				[
					[
						button({
							label: "Write",
							style: "primary",
							customId: sendRoute.id(),
						}),
					],
				],
			),
		);
	},
});

const messageLink = (description: string) => arg.message({ description });

const editmsg = command({
	name: "editmsg",
	slash: { name: "msgs edit" },
	docs: {
		path: "/help/editmsg",
		usage: "editmsg {Required|message link}",
		description: "editmsg [link to a message from {Interpunct}].",
		extendedDescription:
			"Right click / Tap and hold the message from {Interpunct} that you want to edit, and select 'Copy Message Link' to get the message link. {Interpunct} replies with a button that opens an editor with the message's text.",
		examples: [],
	},
	args: {
		message_link: messageLink(
			"Link to one of my messages (Copy Message Link)",
		),
	},
	run(ctx, { message_link: m }) {
		const refused = cannotEdit(ctx, m);
		if (refused) return refused;
		// /msgs edit: straight to the editor
		if (ctx.surface !== "text") return editor(m);
		return offerEditor(ctx, m);
	},
});

const updatemsg = command({
	name: "updatemsg",
	slash: false,
	docs: {
		path: "/help/updatemsg",
		usage: "updatemsg {Required|message link}",
		description:
			"Edit a message from {Interpunct}: it gives you a button that opens an editor with the message's text. Same as {Command|editmsg}.",
		examples: [],
	},
	args: {
		message_link: messageLink(
			"Link to one of my messages (Copy Message Link)",
		),
		code: arg.optional(
			arg.words({ description: "An old message-creator code (ignored)" }),
		),
	},
	run(ctx, { message_link: m, code }) {
		return (
			cannotEdit(ctx, m) ?? offerEditor(ctx, m, code ? CODES_GONE : "")
		);
	},
});

const viewmsgsource = command({
	name: "viewmsgsource",
	slash: { name: "msgs source" },
	docs: {
		path: "/help/viewmsgsource",
		usage: "viewmsgsource {Required|message link}",
		description:
			"viewmsgsource [link to a message]. it will give you the source markdown of the message, as a file.",
		extendedDescription:
			"Right click / Tap and hold the message you want to view source to, and select 'Copy Message Link' to get the message link.",
		examples: [],
	},
	args: {
		message_link: messageLink("Link to the message (Copy Message Link)"),
	},
	run(ctx, { message_link: m }) {
		return cannotReadSource(ctx, m) ?? source(ctx, m);
	},
});

export const commands: Command[] = [sendmsg, editmsg, updatemsg, viewmsgsource];
