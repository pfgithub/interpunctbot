// Role arguments: one role, or every role a text names, by mention, id or name (fuzzy:
// similar names too).

import { localize, type Catalog } from "../i18n";
import * as d from "discord-api-types/v10";
import Fuse from "fuse.js";
import { escapeNoPings } from "../markup";
import { roleDisplay } from "../role-display";
import { comparePositions } from "../../../lib/role-order";
import type { RoleId } from "../../../lib/snowflake";
import {
	ArgError,
	notFound,
	type Arg,
	type ArgDescription,
	type ArgScope,
} from "./core";
import { plainField } from "../wire-text";

export type RoleArg = { id: RoleId; name: string };

/**
 * The roles the text names: by mention or id (one), by exact name (any case, an optional
 * @; every role with that name), or with `fuzzy`, when no name is exact, by similar names
 * (fuse.js, highest role first). Empty: none found.
 */
function rolesNamed(
	text: string,
	scope: ArgScope,
	fuzzy: boolean,
): { roles: RoleArg[]; similar: boolean } {
	const name = text.trim();
	const guildId = scope.guildId;
	if (!name || guildId === undefined) return { roles: [], similar: false };
	const id = /^[\S\s]*?([0-9]{16,})[\S\s]*$/.exec(name)?.[1];
	if (id) {
		const r = scope.guilds.role(guildId, id as RoleId);
		return { roles: r ? [{ id: r.id, name: r.name }] : [], similar: false };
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
	return {
		roles: found.map((r) => ({ id: r.id, name: r.name })),
		similar: exact.length === 0,
	};
}

/**
 * A role by mention, id or exact name. In text it takes the rest of the message. With
 * `fuzzy`, a name that matches no role exactly is looked up by similarity: the
 * roles whose names are similar (fuse.js, highest role first); one is the role, several
 * an error that lists them.
 */
export function role(opts: {
	description: ArgDescription;
	fuzzy?: true;
}): Arg<RoleArg> {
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
			return r ? { id: r.id as RoleId, name: r.name } : notFound("role");
		},
		fromText(text, scope) {
			const name = text.trim();
			const { roles: found, similar } = rolesNamed(
				name,
				scope,
				!!opts.fuzzy,
			);
			const [only] = found;
			if (only && found.length === 1) return { value: only, rest: "" };
			if (found.length === 0 || scope.guildId === undefined)
				return notFound("role");
			const guildId = scope.guildId;
			const listed = found.map(
				(r) =>
					roleDisplay(scope.guilds, guildId, r.id) +
					(found.length <= 4 ? " (`" + r.id + "`)" : ""),
			);
			const named = escapeNoPings(name);
			return new ArgError(
				(t) =>
					similar
						? t.framework.args.similarRoles
						: t.framework.args.sameRoles,
				{
					page: "/arg/role/multiple-found",
					details: (t) =>
						similar
							? t.framework.args.similarRolesFound(
									found.length,
									named,
									listed,
								)
							: t.framework.args.sameRolesFound(
									found.length,
									named,
									listed,
								),
				},
			);
		},
	};
}

/**
 * Every role the text names: as `role`, but several roles
 * with the name, or with `fuzzy` several similar names, are all taken. On slash, one role.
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
			const found = rolesNamed(text, scope, !!opts.fuzzy).roles;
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
