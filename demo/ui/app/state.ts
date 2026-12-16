// Reading the state the server sent: sides, channels, messages, members and slash commands
// (and which side a pane's element is on).

import {
	CHANNEL,
	namePattern,
	type ViewMessage,
} from "../../../sim/flow/view.ts";
import { roleOf, type MessageRef } from "../../../sim/flow/format.ts";
import {
	COMMAND,
	mentionSigil,
	optionsAt,
	OPTION,
	type OptionDef,
} from "../../../sim/flow/slash.ts";
import type { Move, SideState, StepView } from "../../socket-messages.ts";
import type { RenderContext } from "../render.ts";
import type { PageState } from "./page-state.ts";

export function sideAt(ui: PageState, i: number): SideState {
	return ui.state!.sides[i]!;
}

function memberId(ui: PageState, s: SideState, name = ui.me): string {
	return s.members.find((m) => m.name === name)?.id ?? "";
}

export function channelOf(ui: PageState, s: SideState) {
	return s.channels.find((c) => c.key === ui.channelKey);
}

/** A side's steps in a row of the step list: one for a shared step, a pair's side's otherwise. */
export function rowSteps(ui: PageState, row: number, side: number): StepView[] {
	return (
		ui.state!.flow.rows[row]?.[roleOf(side, ui.state!.sides.length)] ?? []
	);
}

/** The step a move runs, with the text the step list shows for it, and how many its side has in the row. */
export function moveStep(
	ui: PageState,
	move: Move,
): (StepView & { count: number }) | undefined {
	const all = rowSteps(ui, move.row, move.side);
	const one = all[move.index];
	return one && { ...one, count: all.length };
}

/** The channel's messages `me` sees on side `i`, oldest first. */
export function visible(ui: PageState, i: number): ViewMessage[] {
	const s = sideAt(ui, i);
	const ch = channelOf(ui, s);
	const id = memberId(ui, s);
	if (!ch) return [];
	return s.messages.filter(
		(m) =>
			m.channelId === ch.id && (!m.ephemeralFor || m.ephemeralFor === id),
	);
}

export type ChannelRow = {
	key: string;
	name: string;
	type: number;
	category?: string;
	viewers: Set<string>;
	/** the sides that have it */
	sides: number[];
};

/** Every side's channels, by key: a channel only one side made is listed too. */
export function allChannels(ui: PageState): ChannelRow[] {
	const rows = new Map<string, ChannelRow>();
	ui.state!.sides.forEach((s, i) => {
		for (const c of s.channels) {
			const category = c.parentId
				? s.channels.find((x) => x.id === c.parentId)?.name
				: undefined;
			const row = rows.get(c.key) ?? {
				key: c.key,
				name: c.name,
				type: c.type,
				...(category ? { category } : {}),
				viewers: new Set<string>(),
				sides: [],
			};
			for (const v of c.viewers) row.viewers.add(v);
			row.sides.push(i);
			rows.set(c.key, row);
		}
	});
	return [...rows.values()];
}

/** The channel a step names (a name, a key with templates, `*` for any text); a category only if asked. */
export function channelNamed(
	ui: PageState,
	where: string,
	categories = false,
): ChannelRow | undefined {
	const re = namePattern(where);
	const rows = allChannels(ui).filter(
		(c) => categories || c.type !== CHANNEL.CATEGORY,
	);
	return (
		rows.findLast((c) => c.key === where || c.name === where) ??
		rows.findLast((c) => re.test(c.key) || re.test(c.name))
	);
}

export function ctxFor(ui: PageState, s: SideState): RenderContext {
	return { names: s.names, me: memberId(ui, s) };
}

export function message(
	ui: PageState,
	i: number,
	id: string,
): ViewMessage | undefined {
	return sideAt(ui, i).messages.find((m) => m.id === id);
}

/**
 * Which message a step acts on, so the other side picks the same one: nothing when it's
 * the newest one that has what the step needs (the runner's default), else its position.
 */
export function refFor(
	ui: PageState,
	i: number,
	id: string,
	has: (m: ViewMessage) => boolean,
): { on?: MessageRef } {
	const list = visible(ui, i).reverse();
	if (list.find(has)?.id === id) return {};
	return { on: { last: list.findIndex((m) => m.id === id) + 1 } };
}

/**
 * "@member", "#general", "@Admin" and ":emoji:" as the flow's templates. Templates name
 * things, so every side's names count: a channel the bot made on one side only is one too.
 */
export function toTemplates(text: string, sides: readonly SideState[]): string {
	const swaps: [string, string][] = sides.flatMap((s) => [
		...s.members.map((m): [string, string] => [
			`@${m.name}`,
			`{${m.name}}`,
		]),
		...s.roles
			.filter((r) => r.name !== "@everyone")
			.map((r): [string, string] => [`@${r.name}`, `{@${r.name}}`]),
		...s.channels.map((c): [string, string] => [
			`#${c.name}`,
			`{#${c.key}}`,
		]),
		...s.emojis.map((e): [string, string] => [
			`:${e.name}:`,
			`{:${e.name}:}`,
		]),
	]);
	swaps.sort((a, b) => b[0].length - a[0].length);
	let out = "";
	let rest = text;
	outer: while (rest) {
		for (const [from, to] of swaps)
			if (rest.startsWith(from) && !/\w/.test(rest[from.length] ?? "")) {
				out += to;
				rest = rest.slice(from.length);
				continue outer;
			}
		out += rest[0];
		rest = rest.slice(1);
	}
	return out;
}

export function entities(s: SideState) {
	return {
		users: s.members.map((m) => m.name),
		roles: s.roles.filter((r) => r.name !== "@everyone").map((r) => r.name),
		channels: s.channels
			.filter((c) => c.type !== CHANNEL.CATEGORY)
			.map((c) => c.name),
		names: Object.fromEntries(
			[...s.members, ...s.roles, ...s.channels].map((x) => [
				x.id,
				x.name,
			]),
		),
	};
}

/** "#" for side `side`'s slash command's channel option, "@" for a user, role or mentionable one. */
export function optionPrefix(
	ui: PageState,
	slashName: string,
	option: string,
	side: number,
): string {
	const [name, ...path] = slashName.split(" ");
	const cmd = slashCommands(ui, side).find((c) => c.name === name);
	if (!cmd) return "";
	try {
		const t = optionsAt(cmd, path).find((o) => o.name === option)?.type;
		return mentionSigil(t);
	} catch {
		return "";
	}
}

/** The side the chat box is in: the slash commands it offers are that side's bot's. */
export function composerSide(ui: PageState): number {
	return Math.max(ui.docked, 0);
}

/** Side `side`'s bot's slash commands (the chat box's side by default). */
export function slashCommands(ui: PageState, side = composerSide(ui)) {
	return sideAt(ui, side).commands.filter(
		(c) => (c.type ?? COMMAND.SLASH) === COMMAND.SLASH,
	);
}

/** Side `side`'s slash commands as Discord's command list shows them: "ticket", "command add", … */
export function commandList(
	ui: PageState,
	side: number,
): { name: string; description: string }[] {
	const out: { name: string; description: string }[] = [];
	const walk = (path: string, defs: OptionDef[], description: string) => {
		const subs = defs.filter(
			(o) =>
				o.type === OPTION.SUB_COMMAND ||
				o.type === OPTION.SUB_COMMAND_GROUP,
		);
		if (!subs.length) out.push({ name: path, description });
		for (const o of subs)
			walk(`${path} ${o.name}`, o.options ?? [], o.description ?? "");
	};
	for (const c of slashCommands(ui, side))
		walk(c.name, c.options ?? [], c.description ?? "");
	return out;
}

export function sideOf(el: HTMLElement): number {
	return Number(el.closest<HTMLElement>(".pane")?.dataset.side ?? 0);
}
