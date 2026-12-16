// A slash command's option tree, as Discord sends it, from the command's registered
// definition, a subcommand path and option values by name (the flow format's `slash` step
// and the demo's command box).

export type OptionDef = {
	type: number;
	name: string;
	description?: string;
	required?: boolean;
	autocomplete?: boolean;
	choices?: { name: string; value: string | number }[];
	options?: OptionDef[];
};

export type SlashCommandDef = {
	id?: string;
	name: string;
	type?: number;
	description?: string;
	options?: OptionDef[];
};

/** Application command types (the page loads this file as it is: no discord-api-types). */
export const COMMAND = { SLASH: 1, MESSAGE: 3 } as const;

export const OPTION = {
	SUB_COMMAND: 1,
	SUB_COMMAND_GROUP: 2,
	STRING: 3,
	INTEGER: 4,
	BOOLEAN: 5,
	USER: 6,
	CHANNEL: 7,
	ROLE: 8,
	MENTIONABLE: 9,
	NUMBER: 10,
	ATTACHMENT: 11,
} as const;

/** What a mention of an option of type `t` starts with: "#" for a channel, "@" for a user, role or mentionable. */
export function mentionSigil(t: number | undefined): string {
	if (t === OPTION.CHANNEL) return "#";
	const mentions: number[] = [OPTION.USER, OPTION.ROLE, OPTION.MENTIONABLE];
	return t !== undefined && mentions.includes(t) ? "@" : "";
}

const isSub = (o: OptionDef) =>
	o.type === OPTION.SUB_COMMAND || o.type === OPTION.SUB_COMMAND_GROUP;

/** The options a command takes after following `path` (its subcommand group and subcommand). */
export function optionsAt(cmd: SlashCommandDef, path: string[]): OptionDef[] {
	let defs = cmd.options ?? [];
	for (const word of path) {
		const sub = defs.find((o) => isSub(o) && o.name === word);
		if (!sub)
			throw new Error(
				`/${cmd.name} has no subcommand "${word}" here (there are ${
					defs
						.filter(isSub)
						.map((o) => o.name)
						.join(", ") || "none"
				})`,
			);
		defs = sub.options ?? [];
	}
	return defs;
}

/**
 * The option tree for `/cmd path… name:value…`. `entity` turns a user's, channel's or
 * role's name into its id (by option type). `focused`: the option being typed, for an
 * autocomplete interaction.
 */
export function buildSlashOptions(
	cmd: SlashCommandDef,
	path: string[],
	values: Record<string, string | number | boolean>,
	entity: (type: number, value: string) => string,
	focused?: string,
): unknown[] {
	const defs = optionsAt(cmd, path);
	if (defs.some(isSub))
		throw new Error(
			`/${[cmd.name, ...path].join(" ")} needs a subcommand: ${defs
				.filter(isSub)
				.map((o) => o.name)
				.join(", ")}`,
		);
	const leaf: unknown[] = [];
	for (const [name, raw] of Object.entries(values)) {
		const def = defs.find((o) => o.name === name);
		if (!def)
			throw new Error(
				`/${[cmd.name, ...path].join(" ")} has no option "${name}" (there are ${
					defs.map((o) => o.name).join(", ") || "none"
				})`,
			);
		const isFocused = name === focused;
		leaf.push({
			type: def.type,
			name,
			value: isFocused ? String(raw) : optionValue(def, raw, entity),
			...(isFocused ? { focused: true } : {}),
		});
	}
	if (focused === undefined) {
		const missing = defs
			.filter((o) => o.required && !Object.hasOwn(values, o.name))
			.map((o) => o.name);
		if (missing.length)
			throw new Error(
				`/${[cmd.name, ...path].join(" ")} needs ${missing.join(", ")}`,
			);
	}
	// wrap in the subcommand (group) nodes, innermost first
	let tree = leaf;
	for (let depth = path.length - 1; depth >= 0; depth--) {
		const word = path[depth]!;
		const parentDefs = optionsAt(cmd, path.slice(0, depth));
		// optionsAt(cmd, path) above checked each word is a subcommand (group) there
		const def = parentDefs.find((o) => isSub(o) && o.name === word)!;
		tree = [{ type: def.type, name: word, options: tree }];
	}
	return tree;
}

function optionValue(
	def: OptionDef,
	raw: string | number | boolean,
	entity: (type: number, value: string) => string,
): string | number | boolean {
	const text = String(raw);
	const choice = def.choices?.find(
		(c) => c.name === text || String(c.value) === text,
	);
	if (choice) return choice.value;
	switch (def.type) {
		case OPTION.INTEGER:
		case OPTION.NUMBER: {
			const n = Number(text);
			if (
				!Number.isFinite(n) ||
				(def.type === OPTION.INTEGER && !Number.isInteger(n))
			)
				throw new Error(
					`option ${def.name}: "${text}" is not a number`,
				);
			return n;
		}
		case OPTION.BOOLEAN:
			return raw === true || text === "true";
		case OPTION.USER:
		case OPTION.CHANNEL:
		case OPTION.ROLE:
		case OPTION.MENTIONABLE:
			return entity(def.type, text);
		default:
			return text;
	}
}
