// Text commands (`ip!name args`) for framework commands. index.ts finds the command (the
// longest name that matches, over these and the old router's) and calls runTextCommand
// with the rest of the message.
//
// Answers look like the old router's (Info.ts): a reply in the channel that starts with the
// author's mention, which pings them (and the bot reacts to their message) only when the
// reply wouldn't be noticed otherwise; errors follow the guild's `commandErrors` setting.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { ArgError } from "./args";
import type { Command } from "./command";
import { makeCtx, type Ctx, type Runtime } from "./context";
import { usageErrorText } from "./docs";
import {
	newErrorCode,
	textInternalErrorText,
	textMissingPermissionsText,
} from "./errors";
import { log } from "../../log";
import { answer } from "./interactions";
import { Msg, Text, raw } from "./message";
import { checkRequires } from "./requires";
import type { Response } from "./response";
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
	const opts = { ownerIds: runtime.ownerIds };
	try {
		const { bot, ...beforeArgs } = cmd.requires;
		const early = await checkRequires(
			{ ...beforeArgs, bot: bot && "in" in bot ? undefined : bot },
			ctx,
			opts,
		);
		if (early) {
			await out.error(early);
			return "denied";
		}
		const scope = { guildId: msg.guildId, guilds: runtime.guilds };
		const args: { [name: string]: unknown } = {};
		let rest = argText;
		for (const [name, a] of Object.entries(cmd.args)) {
			const parsed = a.fromText(rest, scope);
			if (parsed instanceof ArgError) {
				await out.usage(cmd, parsed, prefix);
				return "usage";
			}
			args[name] = parsed.value;
			rest = parsed.rest;
		}
		if (rest.trim()) {
			await out.usage(cmd, undefined, prefix);
			return "usage";
		}
		if (bot && "in" in bot) {
			const late = await checkRequires({ bot }, ctx, { ...opts, args });
			if (late) {
				await out.error(late);
				return "denied";
			}
		}
		await out.send(await answer(() => cmd.run(ctx, args)));
		return "ok";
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
				return await this.reply("", r.message);
			case "error":
				return await this.error(r.error.text);
			case "defer":
				return await this.send(await answer(r.later));
			case "update":
			case "modal":
			case "none":
				throw new Error(`a text command can't answer with "${r.kind}"`);
		}
	}

	/** Info.reply: `<@author>, <marker> text`, split at newlines when it's too long. */
	private async reply(marker: string, m: Msg): Promise<void> {
		const text = m.text ?? new Text("");
		const alert = this.msg.shouldAlert();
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
			await this.runtime.discord.send(this.msg.channelId, {
				text: new Text(part, pings),
				rows: i === 0 ? m.rows : undefined,
			});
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
		if (this.msg.shouldAlert())
			await this.runtime.discord
				.react(this.msg.channelId, this.msg.id, "❌")
				// as Info: a failed reaction doesn't stop the reply
				.catch((e) =>
					log.warn("text reply: reaction failed", { err: e }),
				);
		const perms = guild
			? this.runtime.guilds.botPermissionsFor(this.msg.channelId)
			: undefined;
		const externalEmoji =
			perms === undefined ||
			(perms & P.UseExternalEmojis) === P.UseExternalEmojis;
		await this.reply(externalEmoji ? "<:error:508841130503438356>" : "❌", {
			text,
		});
	}

	async usage(cmd: Command, error: ArgError | undefined, prefix: string) {
		await this.error(
			raw(
				usageErrorText(cmd, error, this.runtime.docs, {
					slash: false,
					prefix,
				}),
			),
		);
	}
}
