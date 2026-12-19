// The /panel builder's changes to the picked button (builder.ts): its text, link, emoji,
// color or role, its place, or removing it; and which roles a button may give.

import {
	canManageRole,
	EMOJI_FIELD,
	emojiForm,
	mention,
	NONE,
	TYPE_EMOJI,
	typedEmoji,
	warning,
	type GuildCtx,
	type Text,
	type Update,
} from "../../framework";
import { everyoneRole, type RoleId } from "../../../lib/snowflake";
import { urlProblem, type PanelButton } from "./stored-panel";
import { COLORS, type BuilderMsg, type State } from "./builder-state";
import { labelForm, linkForm } from "./builder-view";

/** Why the presser can't put a button giving `id` on a message. */
export function cantUse(ctx: GuildCtx, id: RoleId): Text | undefined {
	const t = ctx.t.panels.cantUse;
	const guildId = ctx.guild.id;
	const role = ctx.guilds.role(guildId, id);
	const named = mention({ role: id, ping: false });
	if (id === everyoneRole(guildId)) return t.everyone;
	if (!role) return t.deleted;
	if (role.managed) return t.managed(named);
	const runner = canManageRole(ctx, id, "runner");
	if (runner === "permission") return t.noPermission;
	if (runner === "position") return t.notBelowYours(named);
	const bot = canManageRole(ctx, id, "bot");
	if (bot === "permission") return t.botNoPermission;
	if (bot === "position") return t.notBelowMine(named);
	return undefined;
}

type PickedMsg = Extract<
	BuilderMsg,
	{
		t:
			| "label"
			| "url"
			| "emoji"
			| "typedEmoji"
			| "color"
			| "role"
			| "move"
			| "remove";
	}
>;

/** The builder with a button's page open, for the changes to that button. */
type Picked = {
	ctx: GuildCtx;
	s: State;
	/** the picked button, if one is picked */
	b: PanelButton | undefined;
	/** the picked button with `next` merged into it (nothing when none is picked) */
	at: (next: Partial<PanelButton>) => Update<State, BuilderMsg>;
};

const needsTextOrEmoji = (ctx: GuildCtx) => ({
	response: warning(ctx.t.panels.builder.needsTextOrEmoji),
});

/** Its text: the form first, then the text from its answer. */
function editLabel({ ctx, b, at }: Picked): Update<State, BuilderMsg> {
	if (!b) return {};
	if (!ctx.input?.fields?.has("label")) return { modal: labelForm(ctx.t, b) };
	const label = ctx.input.text("label").trim();
	if (!label && !b.emoji) return needsTextOrEmoji(ctx);
	return at({ label });
}

/**
 * A link button's URL: the form first, then the URL from its answer, kept as typed (with a
 * warning when it can't be opened).
 */
function editUrl({ ctx, b, at }: Picked): Update<State, BuilderMsg> {
	if (b?.action.kind !== "link") return {};
	if (!ctx.input?.fields?.has("url")) return { modal: linkForm(ctx.t, b) };
	const url = ctx.input.text("url").trim();
	const bad = urlProblem(ctx.t, url);
	const changed = at({ action: { kind: "link", url } });
	return bad && "state" in changed && changed.state
		? {
				state: changed.state,
				response: warning(ctx.t.panels.builder.linkProblem(bad)),
			}
		: changed;
}

/** Its emoji, or none (when it has text); "Type an emoji…" opens the form. */
function editEmoji(
	{ ctx, s, b, at }: Picked,
	msg: Extract<BuilderMsg, { t: "emoji" }>,
): Update<State, BuilderMsg> {
	if (!b) return {};
	const id = msg.values[0];
	if (id === TYPE_EMOJI)
		return {
			modal: emojiForm<BuilderMsg>(ctx.t, { on: { t: "typedEmoji" } }),
		};
	if (id && id !== NONE) return at({ emoji: id });
	if (!b.label) return needsTextOrEmoji(ctx);
	const { emoji: _, ...rest } = b;
	return {
		state: {
			...s,
			buttons: s.buttons.map((x, i) => (i === s.pick ? rest : x)),
		},
	};
}

/** The emoji typed in "Type an emoji…"'s form. */
function editTypedEmoji({ ctx, b, at }: Picked): Update<State, BuilderMsg> {
	if (!b) return {};
	const typed = typedEmoji(ctx, ctx.input?.text(EMOJI_FIELD) ?? "");
	if ("problem" in typed) return { response: warning(typed.problem) };
	return at({ emoji: typed.emoji });
}

function editColor(
	{ at }: Picked,
	msg: Extract<BuilderMsg, { t: "color" }>,
): Update<State, BuilderMsg> {
	const c = COLORS.find((x) => x === msg.values[0]);
	return c ? at({ color: c }) : {};
}

/** A role button's role, if the presser may put it on a button. */
function editRole(
	{ ctx, b, at }: Picked,
	msg: Extract<BuilderMsg, { t: "role" }>,
): Update<State, BuilderMsg> {
	const id = ctx.input?.roles()[0];
	if (!id || b?.action.kind !== "role") return {};
	const no = cantUse(ctx, id);
	if (no) return { response: warning(no) };
	const name = ctx.guilds.role(ctx.guild.id, id)?.name ?? "";
	return at({ action: { kind: "role", role_id: id, role_name: name } });
}

/** Swaps it with the button before or after it. */
function move(
	{ s }: Picked,
	msg: Extract<BuilderMsg, { t: "move" }>,
): Update<State, BuilderMsg> {
	if (s.pick === undefined) return {};
	const to = s.pick + msg.by;
	if (to < 0 || to >= s.buttons.length) return {};
	const buttons = [...s.buttons];
	[buttons[s.pick], buttons[to]] = [buttons[to]!, buttons[s.pick]!];
	return { state: { ...s, buttons, pick: to } };
}

function remove({ s }: Picked): Update<State, BuilderMsg> {
	if (s.pick === undefined) return {};
	return {
		state: {
			...s,
			note: undefined,
			buttons: s.buttons.filter((_, i) => i !== s.pick),
			pick: undefined,
		},
	};
}

const PICKED_EDITS: {
	[K in PickedMsg["t"]]: (
		p: Picked,
		msg: Extract<PickedMsg, { t: K }>,
	) => Update<State, BuilderMsg>;
} = {
	label: editLabel,
	url: editUrl,
	emoji: editEmoji,
	typedEmoji: editTypedEmoji,
	color: editColor,
	role: editRole,
	move,
	remove,
};

/** A change to the picked button: its label, link, emoji, color or role, its place, or removing it. */
export function editPicked(
	ctx: GuildCtx,
	s: State,
	msg: PickedMsg,
): Update<State, BuilderMsg> {
	const b = s.pick === undefined ? undefined : s.buttons[s.pick];
	const at = (next: Partial<PanelButton>): Update<State, BuilderMsg> =>
		b && s.pick !== undefined
			? {
					state: {
						...s,
						buttons: s.buttons.map((x, i) =>
							i === s.pick ? { ...x, ...next } : x,
						),
					},
				}
			: {};
	// each message goes to its own kind's change
	const edit = PICKED_EDITS[msg.t] as (
		p: Picked,
		msg: PickedMsg,
	) => Update<State, BuilderMsg>;
	return edit({ ctx, s, b, at }, msg);
}
