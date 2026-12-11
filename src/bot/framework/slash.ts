// Slash command registrations for framework commands. SlashCommandManager.ts merges them
// into the commands it syncs with Discord, so a group like /autodelete can hold old and
// framework subcommands while features are ported one at a time.

import * as d from "discord-api-types/v10";
import type { Command } from "./command";
import type { Registry } from "./feature";

export type SlashPayload = {
	type: d.ApplicationCommandType.ChatInput;
	description: string;
	default_member_permissions: null;
	options: d.APIApplicationCommandOption[];
};

/** A slash description: plain text, at most 100 characters (Discord's limit). */
function clamp(text: string): string {
	return text.length > 100 ? text.substring(0, 99) + "…" : text;
}

function argOptions(cmd: Command): d.APIApplicationCommandBasicOption[] {
	return Object.entries(cmd.args).map(
		([name, a]) =>
			({ ...a.option(), name }) as d.APIApplicationCommandBasicOption,
	);
}

/**
 * The top-level slash commands, by name. `describe` turns a docs description (DG markup)
 * into the plain text Discord shows (SlashCommandManager.ts slashPlainText).
 */
export function slashPayloads(
	registry: Registry,
	describe: (dg: string) => string,
): Map<string, SlashPayload> {
	const top = new Map<string, SlashPayload>();
	const groupPayload = (name: string): SlashPayload => ({
		type: d.ApplicationCommandType.ChatInput,
		description: clamp(registry.slashGroups.get(name) ?? ""),
		default_member_permissions: null,
		options: [],
	});
	for (const [path, cmd] of registry.slash) {
		const words = path.split(" ");
		const description = clamp(describe(cmd.docs.description));
		if (words.length === 1) {
			top.set(words[0], {
				type: d.ApplicationCommandType.ChatInput,
				description,
				default_member_permissions: null,
				options: argOptions(cmd),
			});
			continue;
		}
		let parent = top.get(words[0]);
		if (!parent) top.set(words[0], (parent = groupPayload(words[0])));
		let options: d.APIApplicationCommandOption[] = parent.options;
		if (words.length === 3) {
			const groupName = words[0] + " " + words[1];
			let group = options.find(
				(o): o is d.APIApplicationCommandSubcommandGroupOption =>
					o.type === d.ApplicationCommandOptionType.SubcommandGroup &&
					o.name === words[1],
			);
			if (!group) {
				group = {
					type: d.ApplicationCommandOptionType.SubcommandGroup,
					name: words[1],
					description: clamp(
						registry.slashGroups.get(groupName) ?? "",
					),
					options: [],
				};
				options.push(group);
			}
			options = group.options ?? [];
		}
		options.push({
			type: d.ApplicationCommandOptionType.Subcommand,
			name: words[words.length - 1],
			description,
			options: argOptions(cmd),
		});
	}
	return top;
}

type WithOptions = { options?: d.APIApplicationCommandOption[] };

/**
 * Merges framework subcommands into an old command with the same name (both must be
 * groups); the old command's description stays.
 */
export function mergeSlashCommand<T extends WithOptions>(
	name: string,
	old: T,
	ours: SlashPayload,
): T {
	const isGroup = (o: WithOptions) =>
		(o.options ?? []).every(
			(x) =>
				x.type === d.ApplicationCommandOptionType.Subcommand ||
				x.type === d.ApplicationCommandOptionType.SubcommandGroup,
		);
	if (!old.options?.length || !isGroup(old) || !isGroup(ours))
		throw new Error(`/${name} is defined twice`);
	const options = [...old.options];
	for (const o of ours.options) {
		const i = options.findIndex((x) => x.name === o.name);
		if (i === -1) {
			options.push(o);
			continue;
		}
		const existing = options[i];
		if (
			existing.type !== d.ApplicationCommandOptionType.SubcommandGroup ||
			o.type !== d.ApplicationCommandOptionType.SubcommandGroup
		)
			throw new Error(`/${name} ${o.name} is defined twice`);
		const merged = [...(existing.options ?? []), ...(o.options ?? [])];
		if (new Set(merged.map((x) => x.name)).size !== merged.length)
			throw new Error(
				`/${name} ${o.name}: a subcommand is defined twice`,
			);
		options[i] = { ...existing, options: merged };
	}
	return { ...old, options };
}
