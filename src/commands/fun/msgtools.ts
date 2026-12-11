import Info from "../../Info";
import * as discord from "discord.js";
import * as nr from "../../NewRouter";
import { registerMessageAction } from "../../messageActions";

/** Discord's limit for a text input in a modal. */
const MODAL_TEXT_MAX = 4000;
/** Discord's limit for a message's content. */
const MESSAGE_CONTENT_MAX = 2000;

/** The submitter needs Manage Messages in the channel (sendmsg's runner permission). */
async function canSendHere(info: Info): Promise<boolean> {
	if (info.authorChannelPerms?.has("ManageMessages") ?? true) return true;
	await info.error(
		"You need permisison to `Manage Messages` to use this command",
	);
	return false;
}

nr.ginteractionhandler["SENDMSG"] = {
	async handle(info) {
		if (!(await canSendHere(info))) return;
		await openSendModal(info);
	},
};

/** The Write modal (from the button, or /msgs send). */
async function openSendModal(info: Info) {
	// one message: Discord's 2000 characters
	await info.raw_interaction!.replyModal({
		custom_id: "SENDMSG",
		title: "Send a message",
		components: [
			{
				type: discord.ComponentType.ActionRow,
				components: [
					{
						type: discord.ComponentType.TextInput,
						custom_id: "value",
						style: discord.TextInputStyle.Paragraph,
						label: "Message",
						min_length: 1,
						max_length: MESSAGE_CONTENT_MAX,
						required: true,
					},
				],
			},
		],
	});
}

nr.gmodalhandler["SENDMSG"] = {
	async handle(info, _custom_id, value) {
		// checked again: anyone can submit a modal by hand
		if (!(await canSendHere(info))) return;
		if (!value.trim()) return await info.error("The message is empty.");
		if (value.length > MESSAGE_CONTENT_MAX)
			return await info.error(
				"A message can have at most " +
					MESSAGE_CONTENT_MAX +
					" characters (that's " +
					value.length +
					").",
			);
		// as before: never pings
		await info.channel.send({ content: value, ...Info.msgopts });
		await info.raw_interaction!.replyHiddenHideCommand(
			"<:success:508840840416854026> Sent!",
		);
	},
};

nr.globalCommand(
	"/help/sendmsg",
	"sendmsg",
	{
		usage: "sendmsg",
		description:
			"Write a message in an editor, and {Interpunct} sends it in this channel.",
		examples: [],
		// slash (/msgs send): the handler answers the interaction itself, with the modal
		perms: {
			runner: ["manage_messages_thischannel"],
			slash_do_not_interact: true,
		},
	},
	nr.list(...nr.a.words()),
	async ([wrds], info) => {
		if (info.raw_interaction) return await openSendModal(info);
		return await info.result({
			content:
				(wrds.trim()
					? "Message-creator codes are no longer supported. "
					: "") +
				"Press **Write** to write your message; I'll send it in this channel.",
			components: [
				{
					type: discord.ComponentType.ActionRow,
					components: [
						{
							type: discord.ComponentType.Button,
							style: discord.ButtonStyle.Primary,
							label: "Write",
							custom_id: "SENDMSG",
						},
					],
				},
			],
		});
	},
);

async function confirmEditable(
	msgtoedit: discord.Message,
	info: Info,
): Promise<boolean> {
	if (msgtoedit.author.id !== info.message.client.user.id) {
		await info.error(
			"The message you linked was sent by " +
				msgtoedit.author.toString() +
				", but I can only edit my own messages.",
		);
		return false;
	}
	const theirPerms = (
		msgtoedit.channel as discord.TextChannel
	).permissionsFor(info.message.author);
	if (!theirPerms || !theirPerms.has("ManageMessages")) {
		await info.error(
			"You need permission to Manage Messages in <#" +
				msgtoedit.channel.id +
				"> in order to edit my message.",
		);
		return false;
	}
	if (!msgtoedit.editable) {
		await info.error("I can't edit that message. I'm not sure why.");
		return false;
	}
	return true;
}

/** The message an EDITMSG button or modal points at (custom_id `EDITMSG|<channel>|<message>`). */
async function messageFromEditId(
	custom_id: string,
	info: Info,
): Promise<discord.Message | undefined> {
	const [, channel_id, message_id] = custom_id.split("|");
	const channel = channel_id
		? info.message.client.channels.cache.get(channel_id)
		: undefined;
	if (!channel || !("messages" in channel) || !message_id) {
		await info.error("I can't find that message any more.");
		return undefined;
	}
	try {
		return await channel.messages.fetch({
			message: message_id,
			force: true,
		});
	} catch {
		await info.error("I can't find that message any more.");
		return undefined;
	}
}

/**
 * editmsg/updatemsg: a button that opens a modal with the message's content.
 * Modals only open from an interaction, so a text command posts the button.
 */
async function offerMessageEditor(
	msgtoedit: discord.Message,
	info: Info,
	note = "",
) {
	return await info.result({
		content: note + "Press **Edit** to edit " + msgtoedit.url,
		components: [
			{
				type: discord.ComponentType.ActionRow,
				components: [
					{
						type: discord.ComponentType.Button,
						style: discord.ButtonStyle.Primary,
						label: "Edit",
						custom_id:
							"EDITMSG|" +
							msgtoedit.channel.id +
							"|" +
							msgtoedit.id,
					},
				],
			},
		],
	});
}

nr.ginteractionhandler["EDITMSG"] = {
	async handle(info, custom_id) {
		const msgtoedit = await messageFromEditId(custom_id, info);
		if (!msgtoedit) return;
		if (!(await confirmEditable(msgtoedit, info))) return;
		await openEditModal(info, msgtoedit);
	},
};

/** The Edit modal, prefilled (from the button, or /msgs edit). Permissions are checked by the caller. */
async function openEditModal(info: Info, msgtoedit: discord.Message) {
	const custom_id = "EDITMSG|" + msgtoedit.channel.id + "|" + msgtoedit.id;
	if (msgtoedit.content.length > MODAL_TEXT_MAX) {
		return await info.error(
			"That message has " +
				msgtoedit.content.length +
				" characters, more than the editor holds (" +
				MODAL_TEXT_MAX +
				").",
		);
	}
	await info.raw_interaction!.replyModal({
		custom_id: custom_id,
		title: "Edit message",
		components: [
			{
				type: discord.ComponentType.ActionRow,
				components: [
					{
						type: discord.ComponentType.TextInput,
						custom_id: "value",
						style: discord.TextInputStyle.Paragraph,
						label: "Message",
						min_length: 1,
						max_length: MODAL_TEXT_MAX,
						required: true,
						...(msgtoedit.content
							? { value: msgtoedit.content }
							: {}),
					},
				],
			},
		],
	});
}

nr.gmodalhandler["EDITMSG"] = {
	async handle(info, custom_id, value) {
		const msgtoedit = await messageFromEditId(custom_id, info);
		if (!msgtoedit) return;
		// checked again: permissions may have changed while the modal was open
		if (!(await confirmEditable(msgtoedit, info))) return;
		if (value.length > MESSAGE_CONTENT_MAX)
			return await info.error(
				"I can't edit in more than " +
					MESSAGE_CONTENT_MAX +
					" characters (that's " +
					value.length +
					").",
			);
		await msgtoedit.edit({
			content: value,
			allowedMentions: { parse: [] },
		});
		await info.raw_interaction!.replyHiddenHideCommand(
			"<:success:508840840416854026> Edited!",
		);
	},
};

nr.globalCommand(
	"/help/updatemsg",
	"updatemsg",
	{
		usage: "updatemsg {Required|message link}",
		description:
			"Edit a message from {Interpunct}: it gives you a button that opens an editor with the message's text. Same as {Command|editmsg}.",
		examples: [],
		perms: {}, // handled in body
	},
	nr.list(nr.a.message(), ...nr.a.words()),
	async ([msgtoedit, code], info) => {
		if (!(await confirmEditable(msgtoedit, info))) return;
		return await offerMessageEditor(
			msgtoedit,
			info,
			code.trim()
				? "Message-creator codes are no longer supported. "
				: "",
		);
	},
);

nr.globalCommand(
	"/help/editmsg",
	"editmsg",
	{
		usage: "editmsg {Required|message link}",
		description: "editmsg [link to a message from {Interpunct}].",
		extendedDescription:
			"Right click / Tap and hold the message from {Interpunct} that you want to edit, and select 'Copy Message Link' to get the message link. {Interpunct} replies with a button that opens an editor with the message's text.",
		examples: [],
		perms: { slash_do_not_interact: true }, // handled in body; slash (/msgs edit) answers with the modal
	},
	nr.list(nr.a.message()),
	async ([msgtoedit], info) => {
		if (!(await confirmEditable(msgtoedit, info))) return;
		// /msgs edit: straight to the modal
		if (info.raw_interaction) return await openEditModal(info, msgtoedit);
		return await offerMessageEditor(msgtoedit, info);
	},
);
/** viewmsgsource's check: the user can read that channel's history. */
function canReadSource(msg: discord.Message, info: Info): boolean {
	const theirPerms = (msg.channel as discord.TextChannel).permissionsFor(
		info.message.author,
	);
	return (
		!!theirPerms &&
		theirPerms.has("ReadMessageHistory") &&
		theirPerms.has("ViewChannel")
	);
}
async function confirmCanReadSource(
	msg: discord.Message,
	info: Info,
): Promise<boolean> {
	if (canReadSource(msg, info)) return true;
	await info.error(
		"You need permission to Read Messages + Read Message History in <#" +
			msg.channel.id +
			"> in order to view the message source..",
	);
	return false;
}
/** The source markdown as a file: privately from a slash command or button, else in the channel. */
async function sendSource(msg: discord.Message, info: Info) {
	await msg.fetch();
	if (info.raw_interaction && !info.raw_interaction.has_ackd) {
		return await info.raw_interaction.sendRaw(
			{
				type: discord.InteractionResponseType.ChannelMessageWithSource,
				data: {
					content: "Message source:",
					flags: discord.MessageFlags.Ephemeral,
					attachments: [{ id: "0", filename: "source.md" }],
				},
			},
			[
				{
					name: "source.md",
					key: "files[0]",
					data: Buffer.from(msg.content, "utf-8"),
					contentType: "text/markdown",
				},
			],
		);
	}
	return await info.result({
		content: "Message source:",
		files: [
			{
				attachment: Buffer.from(msg.content, "utf-8"),
				name: "source.md",
			},
		],
	});
}

// The right-click menu (src/messageActions.ts), in menu order
registerMessageAction({
	id: "edit",
	label: "Edit",
	offer: (info, msg) =>
		msg.author.id === info.message.client.user.id &&
		msg.editable &&
		!!(msg.channel as discord.TextChannel)
			.permissionsFor(info.message.author)
			?.has("ManageMessages"),
	async run(info, msg) {
		if (!(await confirmEditable(msg, info))) return;
		await openEditModal(info, msg);
	},
});
registerMessageAction({
	id: "source",
	label: "View source",
	offer: (info, msg) => canReadSource(msg, info),
	async run(info, msg) {
		if (!(await confirmCanReadSource(msg, info))) return;
		await sendSource(msg, info);
	},
});

nr.globalCommand(
	"/help/viewmsgsource",
	"viewmsgsource",
	{
		usage: "viewmsgsource {Required|message link}",
		description:
			"viewmsgsource [link to a message]. it will give you the source markdown of the message, as a file.",
		extendedDescription:
			"Right click / Tap and hold the message you want to view source to, and select 'Copy Message Link' to get the message link.",
		examples: [],
		perms: { slash_do_not_interact: true }, // handled in body; slash (/msgs source) answers privately
	},
	nr.list(nr.a.message()),
	async ([msg], info) => {
		if (!(await confirmCanReadSource(msg, info))) return;
		return await sendSource(msg, info);
	},
);
