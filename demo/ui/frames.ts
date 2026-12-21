// An example flow as a row of screenshots, for the website (tests/scenarios/help-site.test.ts):
// before each step, what the member saw as they took it (the chat box with what they typed,
// the mouse on the button they press, a select open on what they choose, the form filled
// in), drawn as the demo draws Discord (render.ts) with discord.css's frame styles.

import type { MessageRef, Step, StepOf } from "../../sim/flow/format.ts";
import type { FlowSession } from "../../sim/flow/runner.ts";
import { entityId, selectKind } from "../../sim/flow/entities.ts";
import { COMMAND, mentionSigil, optionsAt } from "../../sim/flow/slash.ts";
import {
	allComponents,
	COMPONENT,
	findButton,
	findSelect,
	pickMessage,
	typed,
	type Component,
	type ViewMessage,
} from "../../sim/flow/view.ts";
import { ChannelType } from "discord-api-types/v10";
import { ownGet } from "../../src/lib/safekeys.ts";
import { escapeHtml } from "./markdown.ts";
import { slashHtml, slashOptions } from "./chat-box.ts";
import {
	fileCard,
	renderMessages,
	renderModal,
	type Entities,
	type RenderContext,
} from "./render.ts";

/** One screenshot: what `as` saw as they took a step. */
export type Frame = {
	/** who took the step */
	as: string;
	/** the step's note, if the flow gives one */
	note?: string;
	html: string;
};

/** Marks what the mouse is on: discord.css draws the pointer over it. */
const POINTED = " data-pointed";

/**
 * Step `step` as `session`'s member is about to take it, or undefined for one that shows
 * nothing (a check, a pause, Enter after a typed draft).
 */
export function frameOf(session: FlowSession, step: Step): Frame | undefined {
	const as = step.as ?? session.current?.as;
	const where = step.in ?? session.current?.in;
	if (as === undefined || where === undefined) return undefined;
	const html = drawStep(session, step, as, where);
	if (html === undefined) return undefined;
	return {
		as,
		...(step.note ? { note: step.note } : {}),
		html: `<div class="frame">${html}</div>`,
	};
}

function drawStep(
	session: FlowSession,
	step: Step,
	as: string,
	where: string,
): string | undefined {
	if ("send" in step || "slash" in step)
		return chatBox(session, step, session.channel(where).name);
	if ("click" in step) return clicked(session, step, as, where);
	if ("select" in step) return chosen(session, step, as, where);
	if ("submit" in step) return filled(session, step, as);
	return undefined;
}

/** How the demo draws messages for `as`. */
function contextFor(session: FlowSession, as: string): RenderContext {
	return { names: session.names(), me: session.user(as).id };
}

/** The chat box with a message or a slash command typed in it. */
function chatBox(
	session: FlowSession,
	step: StepOf<"send"> | StepOf<"slash">,
	channel: string,
): string {
	const names = session.names();
	const text =
		"send" in step
			? escapeHtml(typed(step.send, names))
			: slashHtml(
					`/${step.slash.replace(/^\//, "")}`,
					slashOptions(
						{
							slash: step.slash,
							...(step.options && {
								options: Object.fromEntries(
									Object.entries(step.options).map(
										([k, v]) => [
											k,
											typeof v === "string"
												? session.expand(v)
												: v,
										],
									),
								),
							}),
						},
						names,
						(slash, option) => optionSigil(session, slash, option),
					),
				);
	// a picture sent with the message waits above the box, as Discord shows an upload
	const upload =
		"send" in step && step.picture
			? `<div class="frame-upload">${fileCard(step.picture)}</div>`
			: "";
	return `<div class="frame-chat">${upload}<div class="fake-input typing" data-placeholder="Message #${escapeHtml(channel)}">${text}</div></div>`;
}

/** "#" before a channel option's value, "@" before a user's or role's. */
function optionSigil(
	session: FlowSession,
	slash: string,
	option: string,
): string {
	const [name = "", ...path] = slash.replace(/^\//, "").split(/\s+/);
	try {
		const cmd = session.command(name, COMMAND.SLASH);
		return mentionSigil(
			optionsAt(cmd, path).find((o) => o.name === option)?.type,
		);
	} catch {
		return "";
	}
}

/** The message a click or select acts on, as the runner picks it (sim/flow/target.ts). */
function target(
	session: FlowSession,
	as: string,
	where: string,
	ref: MessageRef | undefined,
	has: (v: ViewMessage) => boolean,
): ViewMessage | undefined {
	const m = pickMessage(
		session.messagesFor(session.channel(where), session.user(as)).reverse(),
		(x) => session.view(x),
		ref,
		has,
		session.names(),
	);
	return m && session.view(m);
}

/** The message with the mouse on the button the step presses. */
function clicked(
	session: FlowSession,
	step: StepOf<"click">,
	as: string,
	where: string,
): string | undefined {
	const buttons = (v: ViewMessage) =>
		allComponents(v.components).filter((c) => c.type === COMPONENT.BUTTON);
	const button = (v: ViewMessage) =>
		typeof step.click === "number"
			? buttons(v)[step.click - 1]
			: findButton(v, step.click);
	const m = target(session, as, where, step.on, (v) => !!button(v));
	if (!m) return undefined;
	const index = buttons(m).indexOf(button(m)!) + 1;
	const html = renderMessages([m], contextFor(session, as));
	return html.replace(
		`data-act="click" data-msg="${m.id}" data-index="${index}"`,
		(at) => at + POINTED,
	);
}

/** The message with the step's select open and the mouse on what it chooses. */
function chosen(
	session: FlowSession,
	step: StepOf<"select">,
	as: string,
	where: string,
): string | undefined {
	const m = target(
		session,
		as,
		where,
		step.on,
		(v) => !!findSelect(v, step.placeholder),
	);
	if (!m) return undefined;
	const sel = findSelect(m, step.placeholder)!;
	const names = session.names();
	const wanted = step.select.map((v) => typed(v, names).replace(/^[@#]/, ""));
	const html = renderMessages([m], contextFor(session, as));
	const open = `data-act="open-select" data-msg="${m.id}" data-custom-id="${escapeHtml(sel.custom_id ?? "")}"`;
	const at = html.indexOf(open);
	const end = html.indexOf("</button>", at);
	if (at < 0 || end < 0) return html;
	const close = end + "</button>".length;
	return (
		html.slice(0, at + open.length) +
		' data-open=""' +
		html.slice(at + open.length, close) +
		dropdown(sel, wanted, entitiesOf(session, sel.channel_types)) +
		html.slice(close)
	);
}

/** A select's list of choices, open, with `wanted` ticked and the mouse on the last of them. */
function dropdown(sel: Component, wanted: string[], e: Entities): string {
	const choices =
		sel.type === COMPONENT.STRING_SELECT
			? (sel.options ?? []).map((o) => ({
					label: o.label,
					value: o.value,
					description: o.description,
				}))
			: [
					...(sel.type === COMPONENT.CHANNEL_SELECT
						? e.channels.map((n) => "#" + n)
						: sel.type === COMPONENT.ROLE_SELECT
							? e.roles.map((n) => "@" + n)
							: sel.type === COMPONENT.USER_SELECT
								? e.users.map((n) => "@" + n)
								: [...e.users, ...e.roles].map((n) => "@" + n)),
				].map((label) => ({
					label,
					value: label.slice(1),
					description: undefined,
				}));
	const isChosen = (c: { label: string; value: string }) =>
		wanted.includes(c.label) ||
		wanted.includes(c.value) ||
		wanted.includes(c.label.replace(/^[@#]/, ""));
	const last = choices.filter(isChosen).at(-1);
	return `<div class="frame-dropdown">${choices
		.map(
			(c) =>
				`<div class="frame-option${isChosen(c) ? " chosen" : ""}"${c === last ? POINTED : ""}><span>${escapeHtml(c.label)}${c.description ? `<small>${escapeHtml(c.description)}</small>` : ""}</span>${isChosen(c) ? '<span class="tick">✓</span>' : ""}</div>`,
		)
		.join("")}</div>`;
}

/**
 * The users, roles and channels of the step's server, as the demo's selects offer them;
 * only the channels of `channelTypes`, when a select limits them.
 */
function entitiesOf(session: FlowSession, channelTypes?: number[]): Entities {
	const names: Record<string, string> = {};
	for (const [id, n] of Object.entries(session.names())) names[id] = n.name;
	return {
		users: [...session.users.keys()],
		roles: [...session.roles.keys()],
		channels: [...session.discord.channels.values()]
			.filter(
				(c) =>
					c.guild_id === session.guild.id &&
					(channelTypes
						? channelTypes.includes(c.type)
						: c.type !== ChannelType.GuildCategory),
			)
			.map((c) => c.name),
		names,
	};
}

/** The form the bot opened for `as`, filled in with the step's answers, the mouse on Submit. */
function filled(
	session: FlowSession,
	step: StepOf<"submit">,
	as: string,
): string | undefined {
	const modal = session.modals.get(as);
	if (!modal) return undefined;
	const answers: Record<string, unknown> = {
		...session.formDrafts.get(as),
		...step.submit,
	};
	const components = modal.data.components.map((c) =>
		fill(session, c, answers),
	);
	const html = renderModal(
		{ title: modal.data.title, components },
		entitiesOf(session),
		contextFor(session, as),
	);
	return step.draft
		? html
		: html.replace(
				'<button type="submit" class="btn btn-primary"',
				(b) => b + POINTED,
			);
}

/** A form's part with its answer in it, if `answers` has one (by its label or custom_id). */
function fill(
	session: FlowSession,
	c: Component,
	answers: Record<string, unknown>,
	label = c.label,
): Component {
	if (c.type === COMPONENT.LABEL && c.component)
		return {
			...c,
			component: fill(session, c.component, answers, c.label),
		};
	if (c.type === COMPONENT.ROW)
		return {
			...c,
			components: (c.components ?? []).map((x) =>
				fill(session, x, answers),
			),
		};
	const key = [label, c.custom_id].find(
		(k) => k !== undefined && Object.hasOwn(answers, k),
	);
	if (key === undefined) return c;
	const answer = ownGet(answers, key);
	const names = session.names();
	const wanted = [answer].flat().map((v) => typed(String(v), names));
	switch (c.type) {
		case COMPONENT.TEXT_INPUT:
			return { ...c, value: wanted.join(", ") };
		case COMPONENT.CHECKBOX:
			return { ...c, value: answer === true || answer === "true" };
		case COMPONENT.COLOR_PICKER: {
			const hex = String(answer).trim().replace(/^#/, "");
			return {
				...c,
				...(/^[0-9a-f]{6}$/i.test(hex)
					? { default: parseInt(hex, 16) }
					: { default: undefined }),
			};
		}
		case COMPONENT.STRING_SELECT:
		case COMPONENT.RADIO_GROUP:
		case COMPONENT.CHECKBOX_GROUP:
			return {
				...c,
				options: (c.options ?? []).map((o) => ({
					...o,
					default:
						wanted.includes(o.label) || wanted.includes(o.value),
				})),
			};
		case COMPONENT.USER_SELECT:
		case COMPONENT.ROLE_SELECT:
		case COMPONENT.CHANNEL_SELECT:
		case COMPONENT.MENTIONABLE_SELECT:
			return {
				...c,
				default_values: wanted.map((w) => ({
					id: entityId(
						session,
						selectKind(c.type),
						w.replace(/^[@#]/, ""),
					),
					type: "user",
				})),
			};
		default:
			return c;
	}
}
