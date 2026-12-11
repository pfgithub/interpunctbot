// Text commands (`ip!name args`) for framework commands. index.ts finds the command (the
// longest name that matches, over these and the old router's) and calls runTextCommand
// with the rest of the message.
//
// Answers look like the old router's (Info.ts): a reply in the channel that starts with the
// author's mention, which pings them (and the bot reacts to their message) only when the
// reply wouldn't be noticed otherwise; errors follow the guild's `commandErrors` setting.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { ArgError } from "./args";
import { runCommand, type Command } from "./command";
import { makeCtx, type Ctx, type Runtime } from "./context";
import { usageErrorText } from "./docs";
import {
	MARKERS,
	newErrorCode,
	textInternalErrorText,
	textMissingPermissionsText,
} from "./errors";
import { log } from "../../log";
import { Text, raw } from "./markup";
import { isLayout, prefixView, type View } from "./view";
import { checkRequires } from "./requires";
import { handlerResponse, type Response } from "./response";
import type { UsageResult } from "../../usage";

export type TextMessage = {
	id: string;
	channelId: string;
	guildId: string | undefined;
	authorId: string;
	/** the author's roles; empty in DMs */
	roles: readonly string[];
	/**
	 * Whether a reply should ping and react (Info.shouldAlert): the message is older than
	 * 3 s, or isn't the channel's latest any more.
	 */
	shouldAlert(): boolean;
};

export async function runTextCommand(
	runtime: Runtime,
	cmd: Command,
	argText: string,
	msg: TextMessage,
	prefix: string,
): Promise<UsageResult> {
	const ctx = makeCtx(runtime, {
		surface: "text",
		guildId: msg.guildId,
		channelId: msg.channelId,
		userId: msg.authorId,
		roles: msg.roles,
	});
	const out = new TextReplies(runtime, ctx, msg);
	try {
		const outcome = await runCommand(cmd, ctx, runtime.ownerIds, () => {
			const scope = { guildId: msg.guildId, guilds: runtime.guilds };
			const args: { [name: string]: unknown } = {};
			let rest = argText;
			for (const [name, a] of Object.entries(cmd.args)) {
				const parsed = a.fromText(rest, scope);
				if (parsed instanceof ArgError) return { error: parsed };
				args[name] = parsed.value;
				rest = parsed.rest;
			}
			return rest.trim() ? { error: undefined } : { args };
		});
		switch (outcome.kind) {
			case "denied":
				await out.error(outcome.text);
				return "denied";
			case "usage":
				await out.error(
					raw(
						usageErrorText(cmd, outcome.error, runtime.docs, {
							slash: false,
							prefix,
						}),
					),
				);
				return "usage";
			case "response":
				await out.send(outcome.response);
				return "ok";
		}
	} catch (e) {
		const code = newErrorCode();
		runtime.reportError(msg.guildId ?? "0", "cmd:" + cmd.name, e, {
			channel_id: msg.channelId,
			user_id: msg.authorId,
			route: cmd.name,
			error_code: code,
		});
		const discordError =
			typeof (e as { code?: unknown })?.code === "number";
		await out.error(
			raw(
				discordError
					? textMissingPermissionsText(runtime.guilds.botUserId, code)
					: textInternalErrorText(code),
			),
		);
		return "error";
	}
}

const MAX_LENGTH = 2000;

/** Info.ts splitMessage: at newlines, each part at most 2000 characters. */
function splitAtNewlines(text: string): string[] {
	if (text.length <= MAX_LENGTH) return [text];
	const lines = text.split("\n");
	if (lines.length === 1) throw new RangeError("SPLIT_MAX_LEN");
	const parts: string[] = [];
	let part = "";
	for (const line of lines) {
		if (part && (part + "\n" + line).length > MAX_LENGTH) {
			parts.push(part);
			part = "";
		}
		part += (part ? "\n" : "") + line;
	}
	return [...parts, part].filter((p) => p);
}

class TextReplies {
	constructor(
		private runtime: Runtime,
		private ctx: Ctx,
		private msg: TextMessage,
	) {}

	async send(r: Response): Promise<void> {
		switch (r.kind) {
			case "reply":
				return r.tone
					? await this.marked(r.tone, r.message)
					: await this.reply("", r.message);
			case "error":
				return await this.error(r.error.text);
			case "defer":
				return await this.send(await handlerResponse(r.later));
			case "update":
			case "modal":
			case "none":
				throw new Error(`a text command can't answer with "${r.kind}"`);
		}
	}

	/**
	 * Info.reply: `<@author>, <marker> text`, split at newlines when it's too long. A layout
	 * gets the same prefix in its first text block and isn't split (its text is limited).
	 */
	private async reply(marker: string, m: View): Promise<void> {
		const alert = this.msg.shouldAlert();
		if (isLayout(m)) {
			const prefix = new Text(`<@${this.msg.authorId}>, ${marker} `, {
				users: alert ? [this.msg.authorId] : [],
				roles: [],
				everyone: false,
			});
			await this.runtime.discord.send(
				this.msg.channelId,
				prefixView(m, prefix),
			);
			return;
		}
		const text = m.text ?? new Text("");
		const pings = {
			...text.pings,
			users: alert
				? [...text.pings.users, this.msg.authorId]
				: text.pings.users,
		};
		const parts = splitAtNewlines(
			`<@${this.msg.authorId}>, ${marker} ${text.markdown}`,
		);
		for (const [i, part] of parts.entries())
			// embeds, files and the rest go with the first part
			await this.runtime.discord.send(
				this.msg.channelId,
				i === 0
					? { ...m, text: new Text(part, pings) }
					: { text: new Text(part, pings), silent: m.silent },
			);
	}

	/** Info.error: honours the guild's `commandErrors` setting; ❌ on the message when alerting. */
	async error(text: Text): Promise<void> {
		const guild = this.ctx.guild;
		const setting = guild
			? await guild.settings.getCommandErrors()
			: "always";
		if (setting === "never") return;
		if (setting === "admins") {
			const notAdmin = await checkRequires(
				{ runner: ["manage_bot"] },
				this.ctx,
				{ ownerIds: [] },
			);
			if (notAdmin) return;
		}
		await this.marked("error", { text });
	}

	/**
	 * Info.success / warn / errorAlways: the marker's reaction on the user's message when
	 * alerting, then the reply with the marker (its fallback without Use External Emojis).
	 */
	private async marked(marker: keyof typeof MARKERS, m: View): Promise<void> {
		const [emoji, fallback] = MARKERS[marker];
		if (this.msg.shouldAlert())
			await this.runtime.discord
				.react(this.msg.channelId, this.msg.id, fallback)
				// as Info: a failed reaction doesn't stop the reply
				.catch((e) =>
					log.warn("text reply: reaction failed", { err: e }),
				);
		const perms = this.ctx.guild
			? this.runtime.guilds.botPermissionsFor(this.msg.channelId)
			: undefined;
		const externalEmoji =
			perms === undefined ||
			(perms & P.UseExternalEmojis) === P.UseExternalEmojis;
		await this.reply(externalEmoji ? emoji : fallback, m);
	}
}
