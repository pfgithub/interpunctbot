// A panel: a message with the text and buttons a member built in the editor, sent as it is
// saved. Its role buttons are checked when it is sent (or previewed): the role must exist
// here, and both the sender and the bot must be able to give it.

import { ButtonStyle } from "discord-api-types/v10";
import {
	grantRole,
	ONE_ROLE,
	roleError,
	roleProblemText,
	unsupported,
	type RoleProblem,
} from "./buttons";
import { pickRoles } from "./role-picker";
import {
	docsUrl,
	canManageRole,
	denial,
	mention,
	userMarkdown,
	userPlain,
	type Button,
	type Catalog,
	type Ctx,
	type Text,
	type LegacyMessage,
	inertButton,
} from "../../framework";
import { everyoneRole, type RoleId } from "../../../lib/snowflake";
import { joinPlain, renderedPlain } from "../../framework";

/** A panel button's stored color, the button style it is, and Discord's number for that. */
const COLORS = [
	{ color: "primary", style: "primary", discord: ButtonStyle.Primary },
	{ color: "secondary", style: "secondary", discord: ButtonStyle.Secondary },
	{ color: "accept", style: "success", discord: ButtonStyle.Success },
	{ color: "deny", style: "danger", discord: ButtonStyle.Danger },
] as const;
export type ButtonColor = (typeof COLORS)[number]["color"];

/** The button style of a stored color. */
export function buttonStyle(color: ButtonColor) {
	return COLORS.find((c) => c.color === color)!.style; // every color is listed
}

/** The stored color of a posted button's style (Discord's number); undefined for a link. */
export function colorOfStyle(style: ButtonStyle): ButtonColor | undefined {
	return COLORS.find((c) => c.discord === style)?.color;
}

/** What a panel button does. The editor keeps the fields of an action it switched away from. */
export type ButtonAction =
	| { kind: "nothing" }
	| { kind: "role"; role_id?: RoleId; role_name?: string }
	| { kind: "link"; url?: string }
	/** "Choose roles": a private menu of the message's role buttons' roles */
	| { kind: "choose" }
	// planned, never offered by the editor: shown, and say they aren't supported
	| { kind: "show_panel"; panel?: { owner: string; name: string } }
	| { kind: "open_ticket" }
	| { kind: "unsupported" };

export type PanelButton = {
	color: ButtonColor;
	label: string;
	/** a custom emoji's id, or a unicode emoji */
	emoji?: string;
	action: ButtonAction;
	disabled?: true;
};

/**
 * A panel as saved in the `panels` table and in the editor's state. `one`: members pick one
 * of its roles (a role button takes off the others).
 */
export type SavedPanel = {
	rows: PanelButton[][];
	content?: string;
	one?: true;
};

/** Whether the ctx's user manages the bot here (Manage Server). */
export async function managesServer(ctx: Ctx): Promise<boolean> {
	return (await denial(ctx, { runner: ["manage_server"] })) === undefined;
}

/** Discord's longest button label. */
export const MAX_LABEL = 80;
/** Discord's longest link button URL. */
export const MAX_URL = 512;

/** What's wrong with a link button's URL; undefined if nothing. */
export function urlProblem(t: Catalog, url: string): Text | undefined {
	const p = t.panels.problems;
	if (!url) return p.noUrl;
	if (url.length > MAX_URL) return p.urlTooLong(MAX_URL);
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return p.invalidUrl;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
		return p.notHttp;
	return undefined;
}

/** Why the ctx's user (the sender) can't send a button giving this role here. */
function roleProblem(
	ctx: Ctx,
	id: RoleId | undefined,
): RoleProblem | undefined {
	const guildId = ctx.guild?.id;
	if (
		guildId === undefined ||
		id === undefined ||
		id === everyoneRole(guildId) ||
		!ctx.guilds.role(guildId, id)
	)
		return "missing";
	if (canManageRole(ctx, id, "runner") !== true) return "runner";
	if (canManageRole(ctx, id, "bot") !== true) return "bot";
	return undefined;
}

/**
 * The panel as a message from the ctx's user. "send": the first role button they (or the
 * bot) can't send, or link button with a link it can't open, is an error; "preview": such
 * buttons say why when pressed.
 */
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "preview",
): { message: LegacyMessage };
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "send",
): { message: LegacyMessage } | { error: Text };
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "send" | "preview",
): { message: LegacyMessage } | { error: Text } {
	const rows: Button<never>[][] = [];
	for (const row of panel.rows) {
		const out: Button<never>[] = [];
		for (const btn of row) {
			const action = btn.action;
			const problem =
				action.kind === "role"
					? roleProblem(ctx, action.role_id)
					: undefined;
			// a link it can't open isn't posted: the preview's button opens the website's
			// page that says what's wrong instead
			const badLink =
				action.kind === "link" && mode === "send"
					? urlProblem(ctx.t, action.url ?? "")
					: undefined;
			if (badLink)
				return { error: ctx.t.panels.builder.linkProblem(badLink) };
			if (problem && action.kind === "role" && mode === "send")
				return {
					error: roleProblemText(
						ctx.t,
						problem,
						ctx.t.panels.buttons.roleNamed(
							// as the role was stored ("undefined" for a button with none)
							mention({
								role: String(action.role_id),
								ping: false,
							}),
							userMarkdown(String(action.role_name)),
						),
					),
				};
			out.push(
				panelButton(
					ctx.guildT,
					btn,
					{ sender: ctx.user.id, one: !!panel.one },
					problem && {
						problem,
						role:
							action.kind === "role" ? action.role_id : undefined,
					},
				),
			);
		}
		rows.push(out);
	}
	return {
		// the panel's text as its maker wrote it
		message: { text: userMarkdown(panel.content || "​"), embeds: [], rows },
	};
}

/**
 * `sender`: who sends the panel, whom its role buttons check on every press; `one`: members
 * pick one of its roles; `problem`: why its role can't be given (a preview's button then
 * says so), and the role if it has one
 */
function panelButton(
	t: Catalog,
	btn: PanelButton,
	panel: { sender: string; one: boolean },
	problem: { problem: RoleProblem; role: RoleId | undefined } | undefined,
): Button<never> {
	const action = btn.action;
	const common = {
		type: "button" as const,
		label: userPlain(btn.label || "​"),
		disabled: !!btn.disabled,
		...(btn.emoji ? { emoji: btn.emoji } : {}),
	};
	if (action.kind === "link") {
		const bad = urlProblem(t, action.url ?? "");
		return {
			...common,
			// in a preview, the website's page that says what's wrong, with the reason in its query
			url: bad
				? joinPlain(
						[
							docsUrl("/invalid-url.html") + "?reason=",
							renderedPlain(bad, encodeURIComponent),
						],
						"",
					)
				: action.url!,
		};
	}
	return {
		...common,
		style: buttonStyle(btn.color),
		customId: problem ? refusalId(problem) : actionId(action, panel),
	};
}

/** The custom_id of a preview's role button whose role can't be given: pressing it says why. */
function refusalId(problem: {
	problem: RoleProblem;
	role: RoleId | undefined;
}): string {
	// a role button with no role (the old editor saved some): the bare id, whose answer
	// names no role
	if (!problem.role) return roleError.id();
	return roleError.id(problem.problem, problem.role);
}

/** The custom_id of a button that isn't a link, for a role the sender can give. */
function actionId(
	action: ButtonAction,
	{ sender, one }: { sender: string; one: boolean },
): string {
	const mode = one ? [ONE_ROLE] : [];
	switch (action.kind) {
		case "role":
			// roleProblem found it: a role of this server
			return grantRole.id(action.role_id!, sender, ...mode);
		case "choose":
			return pickRoles.id(sender, ...mode);
		case "nothing":
			return inertButton.id();
		default:
			return unsupported.id();
	}
}
