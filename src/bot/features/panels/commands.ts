// The panel commands (newpanel, editpanel, sendpanel: /panel), grantrolebtn (/button role)
// and notices for the old prompt answers (givetext, giverole, giveemoji), which the editor
// asks for itself now.

import {
	arg,
	button,
	canManageRole,
	command,
	fail,
	hasManageBot,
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
import { panelMessage } from "./panel";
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
		...((await hasManageBot(ctx)) ? [ctx.guild!.id] : []),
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
			examples: [],
		},
		args: {
			name: arg.optional(arg.words({ description: "Panel name" })),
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
		description: "Create a new button panel",
		examples: [],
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
		usage: "grantrolebtn {Required|ButtonText} {Required|role}",
		description: "Create a button that, when clicked, gives people a role.",
		extendedDescription: "Edit the text with {Command|editmsg}.",
		examples: [
			{
				in: "{ExampleUserMessageNoPfx|/button role name: Become Bad role: @bad}",
				out: "{Screenshot|https://i.imgur.com/y56NMZH.png}",
			},
		],
	},
	args: {
		name: arg.backtick({ description: "Button text" }),
		role: arg.role({ description: "Role to give", fuzzy: true }),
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
		description: "edit a button panel",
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
		description: "Send a button panel",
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
	slashGroup("panel", "create button panels"),
	slashGroup("button", "create buttons"),
];
