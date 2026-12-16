// A send only pings who it explicitly lists (the edge adds `allowed_mentions: { parse: [] }`
// to a message without one, src/edge/policy.ts). These helpers build that list.

/**
 * "@everyone" or "@here" anywhere in a text: what Discord pings everyone for when the
 * message allows `parse: ["everyone"]`. A new global regex each call (a shared one would
 * keep its lastIndex between tests).
 */
export function everyonePings(): RegExp {
	return /@(everyone|here)/g;
}

export type AllowedMentions = {
	parse: "everyone"[];
	users: string[];
	roles: string[];
};

const MAX_IDS = 100; // Discord's limit per list

/** The ids without repeats, at most MAX_IDS of them. */
function uniqueCapped(ids: string[]): string[] {
	return [...new Set(ids)].slice(0, MAX_IDS);
}

/** Ping exactly these users (and nobody else). */
export function pingUsers(...ids: string[]): AllowedMentions {
	return { parse: [], users: uniqueCapped(ids), roles: [] };
}

/**
 * Allow every mention written in `template`: the users and roles it mentions,
 * and @everyone/@here if it contains them, plus `extraUsers`.
 *
 * Only for text that was vetted when it was stored (welcome/goodbye and
 * pinbottom strip mentions at set time unless the setter has Mention Everyone;
 * ticket texts strip @everyone/@here). Pass the stored template, not the text
 * after substituting user names, so a name can't add a ping.
 */
export function mentionsIn(
	template: string,
	extraUsers: string[] = [],
): AllowedMentions {
	return {
		parse: everyonePings().test(template) ? ["everyone"] : [],
		users: uniqueCapped([
			...extraUsers,
			...[...template.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]!),
		]),
		// each pattern's group isn't optional, so it's set in every match
		roles: uniqueCapped(
			[...template.matchAll(/<@&(\d+)>/g)].map((m) => m[1]!),
		),
	};
}

/**
 * What a stored text (welcome/goodbye, pinbottom, the ticket ping and welcome)
 * may ping when the bot sends it later, decided when it is set, from what the
 * person setting it could ping themselves: with Mention Everyone, everything it
 * mentions; without, the users it mentions and the roles anyone may mention.
 * Stored next to the text and sent as is, so the bot's own Mention Everyone
 * never pings something its setter couldn't have.
 */
export function mentionsSetterCanSend(
	text: string,
	setter: {
		mentionEveryone: boolean;
		/** whether anyone may mention the role (false for a role not in the guild) */
		isMentionable(roleId: string): boolean;
	},
): AllowedMentions {
	const all = mentionsIn(text);
	if (setter.mentionEveryone) return all;
	return {
		parse: [],
		users: all.users,
		roles: all.roles.filter((id) => setter.isMentionable(id)),
	};
}

/** Roles `text` mentions that `allowed` won't ping (to warn the setter). */
export function unpingedRoles(
	text: string,
	allowed: AllowedMentions,
): string[] {
	return mentionsIn(text).roles.filter((id) => !allowed.roles.includes(id));
}

/** `allowed` plus these users (e.g. the member a {Mention} names). */
export function withUsers(
	allowed: AllowedMentions,
	users: string[],
): AllowedMentions {
	return {
		parse: allowed.parse,
		users: uniqueCapped([...users, ...allowed.users]),
		roles: allowed.roles,
	};
}
