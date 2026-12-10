// The client default is `allowedMentions: { parse: [] }` (bot.ts): a send only
// pings who it explicitly lists. These helpers build that list.

export type AllowedMentions = {
	parse: ("everyone")[],
	users: string[],
	roles: string[],
};

const MAX_IDS = 100; // Discord's limit per list

function uniq(ids: string[]): string[] {
	return [...new Set(ids)].slice(0, MAX_IDS);
}

/** Ping exactly these users (and nobody else). */
export function pingUsers(...ids: string[]): AllowedMentions {
	return { parse: [], users: uniq(ids), roles: [] };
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
export function mentionsIn(template: string, extraUsers: string[] = []): AllowedMentions {
	return {
		parse: /@(everyone|here)/.test(template) ? ["everyone"] : [],
		users: uniq([...extraUsers, ...[...template.matchAll(/<@!?(\d+)>/g)].map(m => m[1])]),
		roles: uniq([...template.matchAll(/<@&(\d+)>/g)].map(m => m[1])),
	};
}
