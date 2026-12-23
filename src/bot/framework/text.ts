// Text commands (`ip!name args`): reading the prefix, finding the command (the longest
// name that matches), and running it (runTextCommand). src/bot/dispatcher.ts calls these
// for every message.
//
// An answer is a Discord reply to the command's message, which pings the author (and the
// bot reacts to their message) only when the reply wouldn't be noticed otherwise; where it
// can't be a reply (the command's message is deleted first, or the bot can't Read Message
// History) it starts with the author's mention instead. Errors follow the guild's
// `commandErrors` setting.

import { MAX_CONTENT } from "./limits";
import { splitParts } from "./text-tree";
import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../lib/snowflake";
import { DEFAULT_PREFIX } from "../../db/guild-row";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { ArgError } from "./args/core";
import { runCommand, type Command } from "./command";
import { createCtx, type Attachment, type Ctx, type Runtime } from "./context";
import { missingArgument, usageErrorText } from "./docs/command-docs";
import { MARKERS, createErrorCode, thrownErrorText } from "./errors";
import { logger } from "../../observability/log";
import { Text, concatText, mergePings, splitText } from "./markup";
import type { Catalog } from "./i18n";
import { isLayout, prefixView, type View } from "./view";
import type { Row } from "./message";
import { checkRequires } from "./requires";
import { handlerResponse, type Response } from "./response";
import type {
	InvocationKind,
	UsageResult,
} from "../../observability/command-usage";

const log = logger("text commands");

export type TextMessage = {
	id: MessageId;
	channelId: ChannelId;
	guildId: GuildId | undefined;
	authorId: UserId;
	/** the author's roles; empty in DMs */
	roles: readonly RoleId[];
	/** the author's nickname, else display name, else username */
	displayName?: string;
	/** the whole message; "" and no attachments where a caller leaves them out */
	content?: string;
	/** the message it's a reply to, if it is one */
	replyingTo?: MessageId;
	attachments?: readonly Attachment[];
	/** the command's name as it was typed: one of its aliases, if one was (lowercase) */
	typedName?: string;
	/**
	 * Whether a reply should ping and react: the message is older than
	 * 3 s, or isn't the channel's latest any more.
	 */
	shouldAlert(): boolean;
};

/**
 * How much of `content` the prefix (matched ignoring case) takes: usually its length, but
 * a letter whose lower case has another length (İ is "i" and a combining dot) makes them
 * differ. The shortest start of `content` that lower-cases to the prefix's lower case.
 */
function prefixLength(content: string, prefix: string): number {
	const want = prefix.toLowerCase();
	if (content.slice(0, prefix.length).toLowerCase() === want)
		return prefix.length;
	for (let i = 1; i <= content.length; i++) {
		const got = content.slice(0, i).toLowerCase();
		if (got === want) return i;
		if (got.length > want.length) break;
	}
	return prefix.length;
}

/**
 * The command text of a message, if it starts with a prefix: the bot's mention (`<@id>` or
 * `<@!id>`), then in DMs `ip!` or nothing at all, in guilds the guild's prefix. The
 * comparison ignores case.
 */
export function parsePrefix(
	content: string,
	o: {
		botUserId: string | undefined;
		/** the guild's prefix; undefined in DMs */
		guildPrefix: string | undefined;
	},
): { commandText: string; kind: InvocationKind } | undefined {
	const dm = o.guildPrefix === undefined;
	const prefixes = [
		...(o.botUserId ? [`<@${o.botUserId}>`, `<@!${o.botUserId}>`] : []),
		...(dm ? [DEFAULT_PREFIX] : []),
		o.guildPrefix ?? "",
	];
	const lc = content.toLowerCase();
	const prefix = prefixes.find((p) => lc.startsWith(p.toLowerCase()));
	if (prefix === undefined) return undefined;
	return {
		commandText: content.slice(prefixLength(content, prefix)).trim(),
		kind: dm
			? "dm"
			: prefix.startsWith("<@")
				? "mention"
				: prefix === DEFAULT_PREFIX
					? "prefix_default"
					: "prefix_custom",
	};
}

/** A text command in the registry. */
export type TextEntry<M> = {
	/** what usage is counted under (an alias counts as its command) */
	name: string;
	run(args: string, msg: M): Promise<UsageResult>;
};

/** Every text command by name (aliases too). */
export class TextRegistry<M> {
	private readonly entries = new Map<string, TextEntry<M>>();
	/** longest first among names that share a start: "a b" before "a" */
	private readonly names: string[];

	constructor(entries: Iterable<[string, TextEntry<M>]>) {
		for (const [name, entry] of entries) {
			if (this.entries.has(name))
				throw new Error(`two text commands named "${name}"`);
			this.entries.set(name, entry);
		}
		this.names = [...this.entries.keys()].sort().reverse();
	}

	/**
	 * The command `commandText` starts with, and the rest as its arguments: the longest
	 * name the text starts with that ends at a space or the end of the text.
	 */
	match(
		commandText: string,
	): { name: string; entry: TextEntry<M>; args: string } | undefined {
		const lc = commandText.toLowerCase();
		for (const name of this.names) {
			if (!lc.startsWith(name)) continue;
			const rest = commandText.slice(name.length);
			if (rest && rest.trim() === rest) continue;
			return { name, entry: this.entries.get(name)!, args: rest.trim() };
		}
		return undefined;
	}
}

/** The ctx of a text command's message. */
function textCtx(runtime: Runtime, msg: TextMessage): Ctx {
	return createCtx(runtime, {
		surface: "text",
		guildId: msg.guildId,
		channelId: msg.channelId,
		userId: msg.authorId,
		roles: msg.roles,
		displayName: msg.displayName,
		textMessage: {
			id: msg.id,
			content: msg.content ?? "",
			attachments: msg.attachments ?? [],
			typedName: msg.typedName,
			...(msg.replyingTo ? { replyingTo: msg.replyingTo } : {}),
		},
	});
}

export async function runTextCommand(
	runtime: Runtime,
	cmd: Command,
	argText: string,
	msg: TextMessage,
	prefix: string,
): Promise<UsageResult> {
	const ctx = textCtx(runtime, msg);
	const out = new TextReplies(runtime, ctx, msg);
	try {
		const outcome = await runCommand(cmd, ctx, runtime.ownerIds, () => {
			const scope = { guildId: ctx.guild?.id, guilds: runtime.guilds };
			const args: { [name: string]: unknown } = {};
			let rest = argText;
			for (const [name, a] of Object.entries(cmd.args)) {
				const parsed = a.fromText(rest, scope);
				// nothing left for it: it's missing, not wrong
				if (parsed instanceof ArgError)
					return {
						error: rest.trim()
							? parsed
							: missingArgument(cmd, name, parsed),
					} as const;
				args[name] = parsed.value;
				rest = parsed.rest;
			}
			return rest.trim() && !cmd.textIgnoresRest
				? ({ leftover: true } as const)
				: { args };
		});
		switch (outcome.kind) {
			case "denied":
				await out.error(outcome.text);
				return "denied";
			case "usage":
			case "leftover": {
				const usage = usageErrorText(
					cmd,
					outcome.kind === "usage" ? outcome.error : undefined,
					runtime.docs,
					ctx.t,
					{ slash: false, prefix },
				);
				await out.error(usage.text, {
					rows: usage.buttons.length ? [usage.buttons] : [],
				});
				return "usage";
			}
			case "response":
				await out.send(outcome.response);
				return "ok";
		}
	} catch (e) {
		await internalError(
			runtime,
			out,
			msg,
			"cmd:" + cmd.name,
			cmd.name,
			e,
			ctx.t,
		);
		return "error";
	}
}

/**
 * What a feature answers to a text command that no command matched (after the prefix):
 * custom commands. Asked in feature-list order, after the command names and before help
 * pages and the unknown-command reply (src/bot/dispatcher.ts).
 */
export type TextFallback = {
	/** what usage counts it under, never the text typed (src/observability/command-usage.ts) */
	usageName: string;
	/** undefined: not this feature's; the next is asked */
	run(
		ctx: Ctx,
		commandText: string,
	): Response | undefined | Promise<Response | undefined>;
};

/** Asks each fallback in turn; the first that answers is sent as a text command's answer. */
export async function runTextFallbacks(
	runtime: Runtime,
	fallbacks: readonly TextFallback[],
	commandText: string,
	msg: TextMessage,
): Promise<{ name: string; result: UsageResult } | undefined> {
	const ctx = textCtx(runtime, msg);
	const out = new TextReplies(runtime, ctx, msg);
	for (const f of fallbacks) {
		try {
			// a thrown UserError is an answer too; undefined is not this fallback's message
			const response = await handlerResponse(() =>
				f.run(ctx, commandText),
			);
			if (response === undefined) continue;
			await out.send(response);
			return { name: f.usageName, result: "ok" };
		} catch (e) {
			const source = "fallback:" + f.usageName;
			await internalError(
				runtime,
				out,
				msg,
				source,
				f.usageName,
				e,
				ctx.t,
			);
			return { name: f.usageName, result: "error" };
		}
	}
	return undefined;
}

/** A handler failed: reported, and the user gets the internal-error text with its code. */
async function internalError(
	runtime: Runtime,
	out: TextReplies,
	msg: TextMessage,
	source: string,
	route: string,
	e: unknown,
	t: Catalog,
): Promise<void> {
	const code = createErrorCode();
	runtime.reportError(msg.guildId, source, e, {
		channel_id: msg.channelId,
		user_id: msg.authorId,
		route,
		error_code: code,
	});
	// shown even where the server hides command errors: the code finds the report (rule 11)
	await out.error(thrownErrorText(t, e, code), { always: true });
}

/** A marker and its space, or nothing: `<@author>, text` has one space without one. */
const spaced = (marker: string) => (marker ? marker + " " : "");

/**
 * Split into messages of at most 2000 characters (Discord's limit) at newlines; a single
 * line longer than that is cut into 2000-character pieces.
 */
export function splitAtNewlines(text: string): string[] {
	return splitParts(text, MAX_CONTENT).map((p) => text.slice(p.start, p.end));
}

class TextReplies {
	constructor(
		private runtime: Runtime,
		private ctx: Ctx,
		private msg: TextMessage,
	) {}

	async send(r: Response): Promise<void> {
		switch (r.kind) {
			case "reply": {
				const sent = r.asIs
					? await this.asIs(r.message)
					: r.tone
						? await this.marked(r.tone, r.message)
						: (
								await this.reply(
									"",
									r.message,
									this.msg.shouldAlert(),
								)
							).ids;
				await r.onSent?.({
					channelId: this.msg.channelId,
					// a reply always sends at least one message
					messageId: sent[0]!,
				});
				if (r.deleteAfterMs !== undefined) {
					await new Promise((done) =>
						setTimeout(done, r.deleteAfterMs),
					);
					// one at a time: a bulk delete needs Manage Messages, even for the
					// bot's own messages
					for (const id of sent)
						await this.runtime.discord.deleteMessages(
							this.msg.channelId,
							[id],
						);
				}
				return;
			}
			case "error":
				return await this.error(r.error.text, { rows: r.error.rows });
			case "defer":
				// the text form of "thinking…"
				await this.runtime.discord
					.typing(this.msg.channelId)
					.catch((e: unknown) =>
						log.warn("typing failed", { err: e }),
					);
				return await this.send(await handlerResponse(r.later));
			case "warned":
				for (const w of r.warnings)
					await this.marked("warning", { text: w });
				return await this.send(r.response);
			case "none":
				return; // the command's effects were its answer
			case "answerFirst":
				await this.send(r.answer);
				return await r.rest();
			case "progress": {
				const { ids, lead } = await this.reply("", r.first, false, {
					mention: r.commandDeleted,
				});
				await r.onSent?.({
					channelId: this.msg.channelId,
					messageId: ids[0]!,
				});
				// what reply put before the first message's text, kept on each edit
				const edit = (v: View) =>
					this.runtime.discord.edit(
						this.msg.channelId,
						ids[0]!, // a reply always sends at least one message
						lead ? prefixView(v, lead) : v,
					);
				return await edit(await r.work(edit));
			}
			case "update":
			case "modal":
				throw new Error(`a text command can't answer with "${r.kind}"`);
		}
	}

	/**
	 * Whether the bot can reply to the command's message here: replying needs Read Message
	 * History (unknown permissions: assumed, and the facade posts without the reply if not).
	 */
	private canReply(): boolean {
		if (!this.ctx.guild) return true;
		const perms = this.runtime.guilds.botPermissionsFor(this.msg.channelId);
		return (
			perms === undefined ||
			(perms & P.ReadMessageHistory) === P.ReadMessageHistory
		);
	}

	/**
	 * `<marker> text` as a Discord reply to the command's message, which pings the author
	 * when `alert`; split at newlines when it's too long. A layout gets the marker in its
	 * first text block and isn't split (its text is limited).
	 *
	 * Where a reply can't tie the answer to the command (`mention`: the command's message is
	 * deleted before the answer; the view replies to another message; or the bot can't Read
	 * Message History), the answer starts with the author's mention instead, which pings
	 * them when `alert`. Returns the ids of the messages sent, and that start (`lead`) if
	 * there is one.
	 */
	private async reply(
		marker: string,
		m: View,
		alert: boolean,
		opts: { mention?: boolean } = {},
	): Promise<{ ids: MessageId[]; lead: Text | undefined }> {
		const author = this.msg.authorId;
		const elsewhere = m.replyTo !== undefined && m.replyTo !== this.msg.id;
		const mentioned =
			opts.mention === true || elsewhere || !this.canReply();
		const lead = mentioned
			? new Text(`<@${author}>, ${spaced(marker)}`, {
					users: alert ? [author] : [],
					roles: [],
					everyone: false,
				})
			: marker
				? new Text(spaced(marker))
				: undefined;
		const replying = mentioned
			? {}
			: {
					replyTo: this.msg.id,
					replyPing: alert || m.replyPing === true,
				};
		if (isLayout(m)) {
			const sent = await this.runtime.discord.send(this.msg.channelId, {
				...(lead ? prefixView(m, lead) : m),
				...replying,
			});
			return { ids: [sent.id], lead };
		}
		const text = m.text ?? new Text("");
		const pings = lead ? mergePings(text.pings, lead.pings) : text.pings;
		const parts = splitText(
			lead ? concatText(lead, text) : text,
			MAX_CONTENT,
		);
		const ids: MessageId[] = [];
		for (const [i, part] of parts.entries()) {
			// embeds, files and the rest go with the first part
			const sent = await this.runtime.discord.send(
				this.msg.channelId,
				i === 0
					? { ...m, ...replying, text: new Text(part.node, pings) }
					: { text: new Text(part.node, pings), silent: m.silent },
			);
			ids.push(sent.id);
		}
		return { ids, lead };
	}

	/**
	 * The message as it is, without the author's mention: a reply to the command's message
	 * that doesn't ping, unless the view replies to another. A long text is split at
	 * newlines.
	 */
	private async asIs(m: View): Promise<MessageId[]> {
		const replying = m.replyTo
			? {}
			: { replyTo: this.msg.id, replyPing: false };
		if (isLayout(m)) {
			const sent = await this.runtime.discord.send(this.msg.channelId, {
				...m,
				...replying,
			});
			return [sent.id];
		}
		const text = m.text ?? new Text("");
		const ids: MessageId[] = [];
		for (const [i, part] of splitText(text, MAX_CONTENT).entries()) {
			const sent = await this.runtime.discord.send(
				this.msg.channelId,
				i === 0
					? { ...m, ...replying, text: part }
					: { text: part, silent: m.silent },
			);
			ids.push(sent.id);
		}
		return ids;
	}

	/**
	 * An error: honours the guild's `commandErrors` setting (`always`: an internal error,
	 * shown anyway); ❌ on the message when alerting, and in place of a hidden error. A hidden error is counted, so the
	 * owner can see how often the setting hides one.
	 */
	async error(
		text: Text,
		opts: { always?: true; rows?: Row<never>[] } = {},
	): Promise<void> {
		const guild = this.ctx.guild;
		const setting =
			guild && !opts.always
				? await guild.settings.loadCommandErrors()
				: "always";
		const hidden =
			setting === "never" ||
			(setting === "admins" &&
				(await checkRequires({ runner: ["manage_server"] }, this.ctx, {
					ownerIds: [],
				})) !== undefined);
		if (hidden) {
			this.runtime.usage.event("error_hidden", setting, guild?.id);
			// the member still sees that it didn't work, without a message for everyone
			await this.runtime.discord
				.react(this.msg.channelId, this.msg.id, MARKERS.error[1])
				.catch((e: unknown) => log.warn("reacting failed", { err: e }));
			return;
		}
		await this.marked("error", {
			text,
			...(opts.rows?.length && { rows: opts.rows }),
		});
	}

	/**
	 * A reply with a marker: the marker's reaction on the user's message when
	 * alerting, then the reply with the marker (its fallback without Use External Emojis).
	 */
	private async marked(
		marker: keyof typeof MARKERS,
		m: View,
	): Promise<MessageId[]> {
		const [emoji, fallback] = MARKERS[marker];
		// decided once: the reaction and the reply's ping go together, though the 3 s can
		// pass between them
		const alert = this.msg.shouldAlert();
		if (alert)
			await this.runtime.discord
				.react(this.msg.channelId, this.msg.id, fallback)
				// a failed reaction doesn't stop the reply
				.catch((e: unknown) => log.warn("reacting failed", { err: e }));
		const perms = this.ctx.guild
			? this.runtime.guilds.botPermissionsFor(this.ctx.channelId)
			: undefined;
		const externalEmoji =
			perms === undefined ||
			(perms & P.UseExternalEmojis) === P.UseExternalEmojis;
		return (await this.reply(externalEmoji ? emoji : fallback, m, alert))
			.ids;
	}
}
