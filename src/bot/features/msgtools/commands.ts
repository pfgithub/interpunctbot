// sendmsg (/msgs send), editmsg (/msgs edit), updatemsg and viewmsgsource (/msgs source):
// write or edit the bot's messages in Discord's editor, and read a message's markdown.

import {
	arg,
	button,
	command,
	designHint,
	designLayout,
	fail,
	labelled,
	message,
	modal,
	modalText,
	openModal,
	raw,
	readBox,
	reply,
	route,
	textInput,
	type Command,
	type Ctx,
	type Response,
} from "../../framework";
import {
	MESSAGE_CONTENT_MAX,
	MODAL_TEXT_MAX,
	cannotEdit,
	cannotReadSource,
	editor,
	offerEditor,
	source,
} from "./common";

const CODES_GONE = "Message-creator codes are no longer supported. ";

/** The Write modal: one message, or a design code from the website. */
function writer(): Response {
	return openModal(
		modal({
			title: "Send a message",
			customId: sendRoute.id(),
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
					}),
				}),
				modalText(raw(designHint("", undefined))),
			],
		}),
	);
}

/**
 * The Write button and modal (`SENDMSG`); the modal's text comes after. Both need Manage
 * Messages in the channel, checked again on the modal: permissions may have changed.
 */
export const sendRoute = route({
	prefix: "SENDMSG",
	requires: { guild: true, runner: ["manage_messages_here"] },
	parse: ([value]) => ({ value }),
	async handle(ctx: Ctx, { value }) {
		if (ctx.surface !== "modal") return writer();
		const text = ctx.input?.text("value") ?? value ?? "";
		if (!text.trim()) return fail("The message is empty.");
		const box = readBox(text);
		if ("problem" in box) return fail(raw(box.problem));
		if (box.design) {
			// never pings
			await ctx.discord.send(
				ctx.channelId,
				designLayout(box.design, (t) => raw(t)),
			);
			return reply(raw("Sent!"), {
				visibility: "private",
				tone: "success",
			});
		}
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
			"Write a message in an editor and have inter·punct send it in this channel.",
		extendedDescription:
			'The message can be up to 2000 characters and never pings anyone. The slash form opens the editor right away; the text form replies with a Write button that opens it. You need Manage Messages in the channel, also when you press Write or send the editor.\n\n{Heading|Common problems}\n- "Message-creator codes are no longer supported." → Press Write and type the message. The old codes are gone.',
		examples: [
			{
				in: "sendmsg",
				out: "{Atmention|you}, Press **Write** to write your message; I'll send it in this channel.",
			},
			{
				custom: "After you write the message and send the editor (only you see this):\n{ExampleBotMessage|{Emoji|success} Sent!}",
			},
		],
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
		description: "Edit a message inter·punct sent, in an editor.",
		extendedDescription:
			'Give a link to the message (Copy Message Link). You need Manage Messages in that message\'s channel. The slash form opens the editor right away; the text form replies with an Edit button. The editor holds up to 4000 characters, and the edited message can have up to 2000. Only the text changes; embeds and buttons stay, and the edit never pings anyone.\n\nYou can also right-click (or tap and hold) the message and choose Apps → interpunct → Edit. Only you see that menu, and each of its buttons checks your permissions again when you press it.\n\n{Heading|Common problems}\n- "You need permission to Manage Messages in #channel in order to edit my message." → Get Manage Messages in the channel of the message.\n- "The message you linked was sent by @member, but I can only edit my own messages." → Link a message that {Interpunct} sent.\n- "There\'s nothing I can do with this message." (from the Apps menu) → None of the menu\'s actions apply to you for that message. Edit needs a message that {Interpunct} sent, and Manage Messages in its channel.',
		examples: [
			{
				in: "editmsg https://discord.com/channels/…",
				out: "{Atmention|you}, Press **Edit** to edit https://discord.com/channels/…",
			},
			{
				custom: "After you edit the message (only you see this):\n{ExampleBotMessage|{Emoji|success} Edited!}",
			},
		],
	},
	args: {
		message_link: messageLink(
			"A link to the message (Copy Message Link); it must be one inter·punct sent",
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
			"Edit a message inter·punct sent, in an editor (same as editmsg).",
		extendedDescription:
			"Works like {Command|editmsg}. Text after the link (an old message-creator code) is ignored.",
		examples: [
			{
				in: "updatemsg https://discord.com/channels/… \\{code\\}",
				out: "{Atmention|you}, Message-creator codes are no longer supported. Press **Edit** to edit https://discord.com/channels/…",
			},
		],
	},
	args: {
		message_link: messageLink(
			"A link to the message (Copy Message Link); it must be one inter·punct sent",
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
		description: "Get a message's text with its formatting, as a file.",
		extendedDescription:
			'Works on any message in this server; you need View Channel and Read Message History in its channel. Only the text is included, not embeds or attachments. The slash form and the right-click menu (Apps → interpunct → View source) reply so only you see it; the text form posts the file in the channel for everyone.\n\n{Heading|Common problems}\n- "You need permission to Read Messages + Read Message History in #channel in order to view the message source.." → Get View Channel and Read Message History in the channel of the message.',
		examples: [
			{
				in: "viewmsgsource https://discord.com/channels/…",
				out: "{Atmention|you}, Message source: (with source.md, the message's text)",
			},
			{
				custom: "{ExampleUserMessageNoPfx|/msgs source message_link:https://discord.com/channels/…}\n{ExampleBotMessage|Message source: (with source.md; only you see it)}",
			},
		],
	},
	args: {
		message_link: messageLink("A link to the message (Copy Message Link)"),
	},
	run(ctx, { message_link: m }) {
		return cannotReadSource(ctx, m) ?? source(ctx, m);
	},
});

export const commands: Command[] = [sendmsg, editmsg, updatemsg, viewmsgsource];
