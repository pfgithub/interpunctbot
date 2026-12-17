// Role arguments: every role a text names, by mention, id or name (fuzzy: similar names
// too).

import { localize, type Catalog } from "../i18n";
import * as d from "discord-api-types/v10";
import Fuse from "fuse.js";
import { comparePositions } from "../../../lib/role-order";
import type { RoleId } from "../../../lib/snowflake";
import { notFound, type Arg, type ArgDescription, type ArgScope } from "./core";
import { plainField } from "../wire-text";

export type RoleArg = { id: RoleId; name: string };

/** The roles the text names (as `roles` says); empty: none found. */
function rolesNamed(text: string, scope: ArgScope, fuzzy: boolean): RoleArg[] {
	const name = text.trim();
	const guildId = scope.guildId;
	if (!name || guildId === undefined) return [];
	const id = /^[\S\s]*?([0-9]{16,})[\S\s]*$/.exec(name)?.[1];
	if (id) {
		const r = scope.guilds.role(guildId, id as RoleId);
		return r ? [{ id: r.id, name: r.name }] : [];
	}
	const lower = name.toLowerCase();
	const exact = scope.guilds.roles(guildId).filter((r) => {
		const n = r.name.trim().toLowerCase();
		return n === lower || "@" + n === lower;
	});
	const found =
		exact.length || !fuzzy
			? exact
			: similarRoles(scope.guilds.roles(guildId), name);
	return found.map((r) => ({ id: r.id, name: r.name }));
}

/**
 * Every role the text names, by mention, id or exact name (any case, an optional @): all
 * the roles with the name, or with `fuzzy`, when no name is exact, all with similar names
 * (fuse.js, highest role first). In text it takes the rest of the message. On slash, one
 * role.
 */
export function roles(opts: {
	description: ArgDescription;
	fuzzy?: true;
}): Arg<RoleArg[]> {
	return {
		kind: "role",
		takesRest: true,
		description: opts.description,
		inGuild: true,
		option: roleOption(opts.description),
		fromSlash(value, resolved) {
			const id = value?.value;
			const r =
				typeof id === "string" ? resolved?.roles?.[id] : undefined;
			return r
				? [{ id: r.id as RoleId, name: r.name }]
				: notFound("role");
		},
		fromText(text, scope) {
			const found = rolesNamed(text, scope, !!opts.fuzzy);
			return found.length ? { value: found, rest: "" } : notFound("role");
		},
	};
}

function roleOption(description: ArgDescription) {
	return (t: Catalog) => ({
		type: d.ApplicationCommandOptionType.Role as const,
		...plainField("description", localize(description, t)),
		required: true,
	});
}

/** Roles whose names are similar to `name`, highest first (comparePositions), by fuse.js. */
function similarRoles<R extends { id: string; name: string; position: number }>(
	candidates: R[],
	name: string,
): R[] {
	const ordered = [...candidates].sort((a, b) => comparePositions(b, a));
	const fuse = new Fuse(ordered, {
		shouldSort: false,
		threshold: 0.2,
		location: 0,
		distance: 100,
		minMatchCharLength: 1,
		keys: ["name"],
	});
	return fuse.search(name).map((r) => r.item);
}
