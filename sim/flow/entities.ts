// Resolving what a step names to what Discord sends: slash commands and their options, and
// the users, channels and roles a slash option or a select names, as ids.

import {
	buildSlashOptions,
	COMMAND,
	OPTION,
	type SlashCommandDef,
} from "./slash.ts";
import { COMPONENT, type Component } from "./view.ts";
import type { FlowSession } from "./runner.ts";

/** What resolving names reads of the session. */
type Session = Pick<
	FlowSession,
	"discord" | "guild" | "users" | "user" | "role" | "channel"
>;

export type EntityKind = "user" | "channel" | "role" | "mentionable";

const OPTION_KINDS = new Map<number, EntityKind>([
	[OPTION.CHANNEL, "channel"],
	[OPTION.ROLE, "role"],
	[OPTION.MENTIONABLE, "mentionable"],
]);

/** What a slash option of this type (user, channel, role, mentionable) names. */
export function optionKind(type: number): EntityKind {
	return OPTION_KINDS.get(type) ?? "user";
}

const SELECT_KINDS = new Map<number, EntityKind>([
	[COMPONENT.CHANNEL_SELECT, "channel"],
	[COMPONENT.ROLE_SELECT, "role"],
	[COMPONENT.MENTIONABLE_SELECT, "mentionable"],
]);

/** What an entity select of this component type chooses. */
export function selectKind(type: number): EntityKind {
	return SELECT_KINDS.get(type) ?? "user";
}

/** A registered application command: a slash command, or a message command (Apps). */
export function findCommand(
	s: Session,
	name: string,
	type: number,
): SlashCommandDef {
	const commands = [
		...s.discord.registeredCommands.values(),
	] as SlashCommandDef[];
	const cmd = commands.find(
		(c) => c.name === name && (c.type ?? COMMAND.SLASH) === type,
	);
	if (!cmd)
		throw new Error(
			`the bot registered no ${type === COMMAND.MESSAGE ? "message command" : "slash command"} "${name}"`,
		);
	return cmd;
}

/** An id for an option or select value naming a user, channel or role. */
export function entityId(s: Session, kind: EntityKind, value: string): string {
	if (/^\d{17,20}$/.test(value)) return value;
	const name = value.replace(/^[@#]/, "");
	if (kind === "channel") return s.channel(name).id;
	if (kind === "role") return s.role(name).id;
	if (kind === "mentionable")
		return s.users.has(name) ? s.user(name).id : s.role(name).id;
	return s.user(name).id;
}

/** The values and `resolved` Discord sends for a select. */
export function selectValues(s: Session, sel: Component, chosen: string[]) {
	if (sel.type === COMPONENT.STRING_SELECT) {
		const values = chosen.map((c) => {
			const o = (sel.options ?? []).find(
				(x) => x.label === c || x.value === c,
			);
			if (!o)
				throw new Error(
					`no option "${c}" (there are ${(sel.options ?? []).map((x) => x.label).join(", ")})`,
				);
			return o.value;
		});
		return { values, resolved: undefined };
	}
	const values = chosen.map((c) => entityId(s, selectKind(sel.type), c));
	// Discord's `resolved` has the same shape as for slash command options
	const resolved = s.discord.resolvedFor(
		s.guild,
		values.map((v) => ({ type: optionType(s, v), value: v })),
	);
	return { values, resolved };
}

/** The slash option type (user, channel or role) of an id, for `resolved`. */
export function optionType(s: Session, id: string): number {
	if (s.discord.channels.has(id)) return OPTION.CHANNEL;
	if (s.guild.roles.some((r) => r.id === id)) return OPTION.ROLE;
	return OPTION.USER;
}

/** A slash step's command name and the options Discord sends ("ticket set" → ticket, [set]). */
export function slashOptions(
	s: Session,
	slash: string,
	options: Record<string, string | number | boolean> = {},
) {
	const [name = "", ...path] = slash.replace(/^\//, "").split(/\s+/);
	const cmd = findCommand(s, name, COMMAND.SLASH);
	return {
		name,
		options: buildSlashOptions(cmd, path, options, (type, value) =>
			entityId(s, optionKind(type), value),
		),
	};
}
