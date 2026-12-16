// Interactions as Discord sends them, for the framework's unit tests: from member 30 in
// channel 20 of guild 10 unless a test says who.

/** Who an interaction is from: a member's id, and their username when the test reads it. */
export type From = { user: string; username?: string };

const OWNER: From = { user: "30" };

/** The fields every interaction has, from `from`. */
export const baseFrom = (from: From = OWNER) => ({
	id: "1",
	application_id: "2",
	token: "t",
	version: 1,
	guild_id: "10",
	channel: { id: "20", type: 0 },
	member: {
		user: {
			id: from.user,
			...(from.username !== undefined ? { username: from.username } : {}),
		},
		roles: [],
		permissions: "0",
	},
});

/** The fields every interaction has, from member 30. */
export const base = baseFrom();

/** A top-level slash command, `name`, with `options`. */
export const slash = (name: string, options: object[] = []) => ({
	...base,
	type: 2,
	data: { type: 1, name, options },
});

/**
 * A slash command by its path of words (a command, then a subcommand group and subcommand),
 * with the last word's `options` and what they resolve to.
 */
export function slashCommand(
	path: string[],
	options: object[],
	resolved?: object,
	from?: From,
) {
	let opts = options;
	for (let i = path.length - 1; i >= 1; i--)
		opts = [
			{
				type: i === path.length - 1 ? 1 : 2,
				name: path[i],
				options: opts,
			},
		];
	return {
		...baseFrom(from),
		type: 2,
		data: { type: 1, name: path[0], options: opts, resolved },
	};
}

/**
 * A press on a component of message 40 (or `messageId`): a button, or a select with
 * `values` chosen. `flags`: the message's (32768: components v2).
 */
export const press = (
	customId: string,
	opts: {
		values?: string[];
		resolved?: object;
		flags?: number;
		type?: number;
		messageId?: string;
		from?: From;
	} = {},
) => ({
	...baseFrom(opts.from),
	type: 3,
	message: { id: opts.messageId ?? "40", flags: opts.flags ?? 0 },
	data: {
		custom_id: customId,
		component_type: opts.type ?? (opts.values ? 3 : 2),
		...(opts.values ? { values: opts.values } : {}),
		...(opts.resolved ? { resolved: opts.resolved } : {}),
	},
});

/** A modal's submit, a text field for each of `values`; `messageId`: the message it was opened from. */
export const submit = (
	customId: string,
	values: string[],
	opts: { messageId?: string; from?: From } = {},
) => ({
	...baseFrom(opts.from),
	type: 5,
	...(opts.messageId ? { message: { id: opts.messageId } } : {}),
	data: {
		custom_id: customId,
		components: values.map((v, i) => ({
			type: 1,
			components: [{ type: 4, custom_id: "f" + i, value: v }],
		})),
	},
});
