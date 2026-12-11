// A panel: a message with the text and buttons a member built in the editor, sent as it is
// saved. Its role buttons are checked when it is sent (or previewed): the role must exist
// here, and both the sender and the bot must be able to give it.

import { grantRole } from "./buttons";
import {
	canManageRole,
	raw,
	type Button,
	type Ctx,
	type Msg,
} from "../../framework";

export type Style = "primary" | "secondary" | "accept" | "deny";
export const STYLES = {
	primary: "primary",
	secondary: "secondary",
	accept: "success",
	deny: "danger",
} as const;

/** What a panel button does. The editor keeps the fields of an action it switched away from. */
export type ButtonAction =
	| { kind: "nothing" }
	| { kind: "role"; role_id?: string; role_name?: string }
	| { kind: "link"; url?: string }
	/** a role button that can't give its role here (previews only) */
	| { kind: "show_error"; message: string }
	// planned, never offered by the editor: shown, and say they aren't supported
	| { kind: "show_panel"; panel?: { owner: string; name: string } }
	| { kind: "open_ticket" }
	| { kind: "unsupported" };

export type PanelButton = {
	color: Style;
	label: string;
	/** a custom emoji's id */
	emoji?: string;
	action: ButtonAction;
	disabled?: true;
};

/** A panel as saved in the `panels` table and in the editor's state. */
export type SavedPanel = { rows: PanelButton[][]; content?: string };

export function invalidURL(url: string): string | undefined {
	if (!url) return "No URL";
	if (url.length > 512) return "URL must be less than 512 characters";
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch (e) {
		return (
			"Invalid URL. URL must start with `http://` or `https://`. " +
			String(e)
		);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
		return "URL must start with `http://` or `https://`";
	return undefined;
}

export function invalidLabel(label: string): string | undefined {
	return label.length <= 80
		? undefined
		: "Label must be at most 80 characters long";
}

/** Why the ctx's user (the sender) can't send a button giving this role here. */
function roleProblem(
	ctx: Ctx,
	action: { role_id?: string; role_name?: string },
): string | undefined {
	const guildId = ctx.guild?.id;
	const id = action.role_id;
	const mention = `<@&${id}> (@${action.role_name})`;
	if (
		guildId === undefined ||
		id === undefined ||
		id === guildId ||
		!ctx.guilds.role(guildId, id)
	)
		return `Role ${mention} does not exist on this server.`;
	if (canManageRole(ctx, id, "runner") !== true)
		return `You do not have permission to give people ${mention}. You must have permission to Manage Roles and your highest role must be higher than the role you are trying to give.`;
	if (canManageRole(ctx, id, "bot") !== true)
		return `I do not have permission to give people ${mention}. I must have permission to Manage Roles and my highest role must be higher than the role I am trying to give.`;
	return undefined;
}

/**
 * The panel as a message from the ctx's user. "send": the first role button they (or the
 * bot) can't send is an error; "preview": such buttons say why when pressed.
 */
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "preview",
): { message: Msg };
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "send",
): { message: Msg } | { error: string };
export function panelMessage(
	ctx: Ctx,
	panel: SavedPanel,
	mode: "send" | "preview",
): { message: Msg } | { error: string } {
	const rows: Button<never>[][] = [];
	for (const row of panel.rows) {
		const out: Button<never>[] = [];
		for (const btn of row) {
			let action = btn.action;
			if (action.kind === "role") {
				const problem = roleProblem(ctx, action);
				if (problem && mode === "send") return { error: problem };
				if (problem) action = { kind: "show_error", message: problem };
			}
			out.push(panelButton(btn, action, ctx.user.id));
		}
		rows.push(out);
	}
	return {
		message: { text: raw(panel.content || "​"), embeds: [], rows },
	};
}

/** `sender`: who sends the panel, whom its role buttons check on every press */
function panelButton(
	btn: PanelButton,
	action: ButtonAction,
	sender: string,
): Button<never> {
	const common = {
		type: "button" as const,
		label: btn.label || "​",
		disabled: !!btn.disabled,
		...(btn.emoji ? { emoji: btn.emoji } : {}),
	};
	if (action.kind === "link") {
		const bad = invalidURL(action.url ?? "");
		return {
			...common,
			url: bad
				? "https://interpunct.info/invalid-url?reason=" +
					encodeURIComponent(bad)
				: action.url!,
		};
	}
	return {
		...common,
		style: STYLES[btn.color],
		customId:
			action.kind === "role"
				? // checked by roleProblem: a role of this server
					grantRole.id(action.role_id!, sender)
				: action.kind === "nothing"
					? "NONE"
					: action.kind === "show_error"
						? "ERROR_PERMS"
						: "UNSUPPORTED",
	};
}
