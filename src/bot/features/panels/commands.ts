// The panel commands (newpanel, editpanel, sendpanel: /panel), grantrolebtn (/button role)
// and notices for the old prompt answers (givetext, giverole, giveemoji), which the editor
// asks for itself now.

import {
	arg,
	button,
	canManageRole,
	command,
	fail,
	manageRoleError,
	md,
	none,
	raw,
	reply,
	slashGroup,
	type Ctx,
	type Response,
} from "../../framework";
import { removed } from "../channels/removed";
import { newEditor, openedEditor, panelEditor } from "./editor";
import { managesBot, panelMessage } from "./panel";
import { loadPanel } from "./storage";
import { grantRole } from "./buttons";

/** Text commands answer with what they post; slash gets an ephemeral ✓. */
const posted = (ctx: Ctx): Response =>
	ctx.surface === "text" ? none : reply("✓", { visibility: "private" });

/**
 * The saved panel `name` the runner may use: the server's (if they manage the bot), else
 * their own.
 */
async function findPanel(ctx: Ctx, name: string) {
	const owners = [
		...((await managesBot(ctx)) ? [ctx.guild!.id] : []),
		ctx.user.id,
	];
	for (const owner of owners) {
		const found = await loadPanel(owner, name);
		if (found) return { owner, ...found };
	}
	return undefined;
}

const notFound = (name: string) =>
	fail(
		md`I can't find a saved panel named ${name}. To choose one from a list, leave out the name.`,
	);

function editorCommand(opts: {
	name: string;
	slash: string;
	mode: "edit" | "send";
	usage: string;
	description: string;
	extendedDescription: string;
	examples: { in: string; out: string }[];
	argument: string;
	/** with a panel name: the answer */
	named(
		ctx: Ctx,
		name: string,
		found: NonNullable<Awaited<ReturnType<typeof findPanel>>>,
	): Promise<Response>;
}) {
	return command({
		name: opts.name,
		slash: { name: opts.slash },
		docs: {
			path: "/help/buttons/" + opts.name,
			usage: opts.usage,
			description: opts.description,
			extendedDescription: opts.extendedDescription,
			examples: opts.examples,
		},
		args: {
			name: arg.optional(arg.words({ description: opts.argument })),
		},
		requires: { guild: true, fun: true },
		async run(ctx, { name }) {
			const wanted = name?.trim();
			if (wanted) {
				const found = await findPanel(ctx, wanted);
				return found
					? await opts.named(ctx, wanted, found)
					: notFound(wanted);
			}
			await panelEditor.post(ctx, await newEditor(ctx, opts.mode));
			return posted(ctx);
		},
	});
}

const newpanel = command({
	name: "newpanel",
	slash: { name: "panel new" },
	docs: {
		path: "/help/buttons/newpanel",
		usage: "newpanel",
		description:
			"Build a message with buttons that give roles or open links.",
		extendedDescription: `{Interpunct} posts an editor that only you can use.
1. Set the message text (up to 2000 characters).
2. Add buttons. Each has text, an optional emoji, a color, and an action: Nothing, Role or Link.
3. Press Preview to see the panel. Only you see the preview.
4. Save the panel, with a name of up to 60 characters. Save it to the server (you need Manage Server or the bot manager role) or to your own account.
5. Press Send. The editor message turns into the panel.

After you save a panel to the server, Add server command makes a custom command that sends the panel.

Role buttons are checked when you send: you need Manage Roles, and your highest role must be above each role. After that, each press checks that you still can.`,
		examples: [
			{
				in: "newpanel",
				out: "an editor with Content: 🖉 Edit, Buttons: 🖉 Edit, 🖫 Save Panel and 👁 Preview",
			},
			{
				custom: "After you save:\n{ExampleBotMessage|Your panel has been saved.}",
			},
			{
				in: "(someone else presses an editor button)",
				out: "{Emoji|failure} This is not your panel.",
			},
		],
	},
	args: {},
	requires: { guild: true, fun: true },
	async run(ctx) {
		await panelEditor.post(ctx, await newEditor(ctx, "new"));
		return posted(ctx);
	},
});

const grantrolebtn = command({
	name: "grantrolebtn",
	slash: { name: "button role" },
	docs: {
		path: "/help/buttons/grantrolebtn",
		usage: "grantrolebtn {Required|button text} {Required|role}",
		description:
			"Post a button that gives members a role, and removes it when they press it again.",
		extendedDescription: `The message holding the button has no text; add some with {Command|editmsg}. As well as Manage Server or the bot manager role, you need Manage Roles, and your highest role must be above the role. {Interpunct} needs Manage Roles, and its highest role must be above the role too. Each press checks that you still can give the role. In the text form, the button text is one word, or several words in backticks (\`Get notified\`). Backticked text can't contain characters like * _ ~ < > ( ) : ' ".

{Heading|Common problems}
- "I can't give that role: it isn't below my highest role." → move {Interpunct}'s role above it.
- "This button can't give @role any more" → you left, or can no longer give the role: post the button again.`,
		examples: [
			{
				in: "grantrolebtn `Be Cool` @cool",
				out: 'a message with a "Be Cool" button; pressing it shows "Given role @cool. Press the button again to undo."',
			},
			{
				custom: "From a member without Manage Server:\n{ExampleUserMessage|grantrolebtn Cool @cool}\n{ExampleBotMessage|{Emoji|failure} You need permisison to `Manage Server` to use this command}",
			},
		],
	},
	args: {
		name: arg.backtick({ description: "The text on the button" }),
		role: arg.role({
			description: "The role the button gives and takes away",
			fuzzy: true,
		}),
	},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx, { name, role }) {
		for (const who of ["runner", "bot"] as const) {
			const refused = canManageRole(ctx, role.id, who);
			if (refused !== true)
				return await manageRoleError(ctx, who, refused);
		}
		await ctx.discord.send(ctx.channelId, {
			text: raw("​"),
			embeds: [],
			rows: [
				[
					button({
						label: name.trim() || "​",
						style: "primary",
						customId: grantRole.id(role.id, ctx.user.id),
					}),
				],
			],
		});
		return posted(ctx);
	},
});

const prompted =
	"The panel editor asks for text, roles and emoji itself now: press the button in the editor again.";

export const commands = [
	newpanel,
	editorCommand({
		name: "editpanel",
		slash: "panel edit",
		mode: "edit",
		usage: "editpanel {Optional|panel name}",
		description: "Open a saved panel in the editor to change it.",
		extendedDescription:
			"Give a panel's name to open it. Leave the name out to choose from a list of the 10 most recently saved panels:\n- of this server (only if you have Manage Server or the bot manager role)\n- of your own\n\nIf you save over an existing name, {Interpunct} asks before it replaces the panel.",
		argument: "The saved panel to open (leave empty to choose from a list)",
		examples: [
			{
				in: "editpanel roles",
				out: "the editor, with the panel roles open",
			},
		],
		async named(ctx, name, found) {
			await panelEditor.post(
				ctx,
				openedEditor(ctx, ctx.user.id, found.owner, name, found),
			);
			return posted(ctx);
		},
	}),
	editorCommand({
		name: "sendpanel",
		slash: "panel send",
		mode: "send",
		usage: "sendpanel {Optional|panel name}",
		description: "Send one of your saved panels in this channel.",
		extendedDescription:
			"Give a panel's name to send it. Leave the name out to choose from a list, as {Command|editpanel} shows it; the list message then turns into the panel. A name finds the server's panel first if you have Manage Server or the bot manager role, then your own. Role buttons are checked against you: you need Manage Roles, and your highest role must be above each role.",
		argument: "The saved panel to send (leave empty to choose from a list)",
		examples: [
			{
				in: "sendpanel roles",
				out: 'the panel, for example "Pick a role!" with a Get Cool button',
			},
		],
		async named(ctx, _name, found) {
			const shown = panelMessage(ctx, found.panel, "send");
			if ("error" in shown) return fail(raw(shown.error));
			await ctx.discord.send(ctx.channelId, shown.message);
			return posted(ctx);
		},
	}),
	grantrolebtn,
	removed("givetext", prompted),
	removed("giverole", prompted),
	removed("giveemoji", prompted),
];

export const slashGroups = [
	slashGroup("panel", "Build, change and send panels of buttons."),
	slashGroup("button", "Post buttons that give members a role."),
];
