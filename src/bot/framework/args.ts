// Argument kinds. Each one gives the slash option it registers, reads that option's value,
// and parses itself from the start of a text command's remaining words, resolved against
// our own guild state. Text errors name an /arg/… docs page.
//
// `arg` below lists every kind. args/core.ts has what they are made of (Arg, ArgError);
// the kinds are in args/: entities.ts, roles.ts, values.ts and combinators.ts.

import { before, optional, refine, tagged, textOnly } from "./args/combinators";
import { attachment, channel, emoji, messageLink, user } from "./args/entities";
import { role, roles } from "./args/roles";
import { backtick, duration, number, oneOf, word, words } from "./args/values";

export const arg = {
	attachment,
	before,
	message: messageLink,
	backtick,
	channel,
	role,
	roles,
	user,
	word,
	words,
	emoji,
	oneOf,
	tagged,
	number,
	duration,
	optional,
	refine,
	textOnly,
};
