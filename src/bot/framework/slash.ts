// Slash command registrations for framework commands. src/bot/slash-commands.ts adds them to
// the commands it syncs with Discord.

import * as d from "discord-api-types/v10";
import type { Command } from "./command";
import { permissionBit } from "./requires";
import type { FeatureRegistry } from "./feature";
import { truncate } from "../../lib/text";
import { MAX_SLASH_DESCRIPTION } from "./limits";

export type SlashPayload = {
	type: d.ApplicationCommandType.ChatInput;
	description: string;
	/** the permissions a member needs to see it, as a bit string; null: everyone */
	default_member_permissions: string | null;
	options: d.APIApplicationCommandOption[];
	name_localizations?: d.LocalizationMap;
	description_localizations?: d.LocalizationMap;
	integration_types?: d.ApplicationIntegrationType[];
	contexts?: d.InteractionContextType[];
};

const INTEGRATION = {
	guild: d.ApplicationIntegrationType.GuildInstall,
	user: d.ApplicationIntegrationType.UserInstall,
};
const CONTEXT = {
	guild: d.InteractionContextType.Guild,
	botDm: d.InteractionContextType.BotDM,
	privateChannel: d.InteractionContextType.PrivateChannel,
};

/** integration_types and contexts, only when the command sets them (else Discord's defaults) */
function installFields(cmd: Command) {
	return cmd.install
		? {
				integration_types: cmd.install.integrationTypes.map(
					(t) => INTEGRATION[t],
				),
				contexts: cmd.install.contexts.map((c) => CONTEXT[c]),
			}
		: {};
}

/**
 * The permissions the slash command's `requires.runner` asks for, so members who
 * can't use it don't see it; null for everyone.
 * The owner-only commands stay null too (owners aren't a permission).
 */
function seenBy(cmd: Command): string | null {
	const runner = cmd.requires.runner ?? [];
	if (!runner.length) return null;
	let bits = 0n;
	for (const perm of runner) {
		if (perm === "bot_owner") return null;
		bits |= permissionBit(perm);
	}
	return bits.toString();
}

/** A command that requires a server is offered only in servers. */
function serverOnly(cmd: Command): boolean {
	return !cmd.install && !!cmd.requires.guild;
}

/** name_localizations and description_localizations, only when set */
function localizationFields(
	cmd: Command,
	describe: (dg: string) => string,
): {
	name_localizations?: d.LocalizationMap;
	description_localizations?: d.LocalizationMap;
} {
	const entries = Object.entries(cmd.localizations ?? {});
	const map = (
		pick: (l: {
			name?: string;
			description?: string;
		}) => string | undefined,
	) => {
		const pairs = entries.flatMap(([locale, l]) => {
			const v = l && pick(l);
			return v === undefined ? [] : [[locale, v] as const];
		});
		return pairs.length ? Object.fromEntries(pairs) : undefined;
	};
	const names = map((l) => l.name);
	const descriptions = map((l) =>
		l.description === undefined
			? undefined
			: clamp(describe(l.description)),
	);
	return {
		...(names && { name_localizations: names }),
		...(descriptions && { description_localizations: descriptions }),
	};
}

/** A slash description: plain text, cut to Discord's limit. */
function clamp(text: string): string {
	return truncate(text, MAX_SLASH_DESCRIPTION);
}

function argOptions(cmd: Command): d.APIApplicationCommandBasicOption[] {
	return Object.entries(cmd.args)
		.filter(([, a]) => !a.textOnly)
		.map(
			([name, a]) =>
				({ ...a.option(), name }) as d.APIApplicationCommandBasicOption,
		);
}

/**
 * The top-level slash commands, by name. `describe` turns a docs description (DG markup)
 * into the plain text Discord shows (src/bot/framework/docs/markup/plain.ts slashPlainText).
 */
export function slashPayloads(
	registry: FeatureRegistry,
	describe: (dg: string) => string,
): Map<string, SlashPayload> {
	const top = new Map<string, SlashPayload>();
	/** each top-level command's commands (itself, or its subcommands) */
	const under = new Map<string, Command[]>();
	for (const [path, cmd] of registry.slash) {
		const words = path.split(" ");
		// split always returns at least one part
		const first = words[0]!;
		under.set(first, [...(under.get(first) ?? []), cmd]);
		// command() refuses a notice with a slash form
		if ("notice" in cmd.docs) throw new Error(`/${path}: a notice`);
		const description = clamp(
			describe(
				("slashDescription" in cmd.docs && cmd.docs.slashDescription) ||
					cmd.docs.description,
			),
		);
		if (words.length === 1) {
			top.set(first, {
				type: d.ApplicationCommandType.ChatInput,
				description,
				default_member_permissions: null,
				options: argOptions(cmd),
				...localizationFields(cmd, describe),
				...installFields(cmd),
			});
			continue;
		}
		const parent = parentOf(registry, top, words, cmd);
		subcommandsIn(registry, parent, words).push({
			type: d.ApplicationCommandOptionType.Subcommand,
			// the last word: words isn't empty
			name: words[words.length - 1]!,
			description,
			options: argOptions(cmd),
			...localizationFields(cmd, describe),
		});
	}
	for (const [name, payload] of top) showTo(payload, under.get(name) ?? []);
	return top;
}

/**
 * The top-level command a subcommand at `path` goes under, made (as a group) if it isn't
 * yet. Where a command is offered is the top-level command's: its subcommands agree.
 */
function parentOf(
	registry: FeatureRegistry,
	top: Map<string, SlashPayload>,
	words: readonly string[],
	cmd: Command,
): SlashPayload {
	const first = words[0]!;
	const install = installFields(cmd);
	let parent = top.get(first);
	if (!parent)
		top.set(
			first,
			(parent = {
				type: d.ApplicationCommandType.ChatInput,
				description: clamp(registry.slashGroups.get(first) ?? ""),
				default_member_permissions: null,
				options: [],
				...install,
			}),
		);
	const same = (a?: readonly number[], b?: readonly number[]) =>
		a?.length === b?.length && (a ?? []).every((x, i) => x === b?.[i]);
	if (
		!same(install.integration_types, parent.integration_types) ||
		!same(install.contexts, parent.contexts)
	)
		throw new Error(
			`/${words.join(" ")}: every subcommand of /${first} needs the same install`,
		);
	return parent;
}

/**
 * The options list a subcommand named by `words` goes in: its top-level command's, or
 * for three words, its subcommand group's (made if it isn't yet).
 */
function subcommandsIn(
	registry: FeatureRegistry,
	parent: SlashPayload,
	words: string[],
): d.APIApplicationCommandOption[] {
	if (words.length !== 3) return parent.options;
	const second = words[1]!;
	let group = parent.options.find(
		(o): o is d.APIApplicationCommandSubcommandGroupOption =>
			o.type === d.ApplicationCommandOptionType.SubcommandGroup &&
			o.name === second,
	);
	if (!group) {
		group = {
			type: d.ApplicationCommandOptionType.SubcommandGroup,
			name: second,
			description: clamp(
				registry.slashGroups.get(words[0] + " " + second) ?? "",
			),
			options: [],
		};
		parent.options.push(group);
	}
	return group.options ?? [];
}

/**
 * A top-level command shows to whoever may use any of its commands: their shared
 * permissions, or everyone when they differ; servers only when every one needs a server.
 */
function showTo(payload: SlashPayload, cmds: Command[]): void {
	const seen = new Set(cmds.map(seenBy));
	const [only] = seen;
	payload.default_member_permissions =
		seen.size === 1 && only !== undefined ? only : null;
	if (cmds.length && cmds.every(serverOnly))
		payload.contexts = [d.InteractionContextType.Guild];
}
