// The picture tests' commands that take a link: posting a picture by its web address,
// refreshing a signed link, reporting a linked message's pictures, and watching a channel.

import type { DiscordRest } from "../../../transport/discord-rest";
import {
	arg,
	command,
	defer,
	hiddenDocs,
	raw,
	reply,
	type Command,
} from "../../framework";
import { linkAsTyped, signature, unsigned } from "./links";
import { describePictures } from "./message-pictures";
import { postAndReport, postPicture, refreshLinks } from "./posting";
import { WATCH_FOR, WATCH_MS, type Watches } from "./watch";

/** only the bot's owners (config.json "owners") run the picture tests */
export const OWNER = { runner: ["bot_owner"] } as const;

/** `name`: the command's name, which its path is made from */
export const ownerDocs = (name: string, description: string) =>
	hiddenDocs(
		"/help/owner/" + name.split(" ").slice(0, 2).join("-"),
		description,
	);

export function linkCommand(rest: DiscordRest, watches: Watches): Command {
	return command({
		name: "pictest link",
		docs: ownerDocs(
			"pictest link",
			"Posts a picture by its web address, as given and without Discord's signature, and shows what Discord made of each.",
		),
		args: { url: arg.words({ description: "a picture's web address" }) },
		requires: OWNER,
		run: (ctx, { url }) => {
			const given = linkAsTyped(url);
			const bare = unsigned(given);
			if (!bare) return reply("That isn't a web address.");
			const post = (label: string, link: string) => () =>
				postPicture(rest, ctx.channelId, label, link);
			return defer("public", async () => {
				const posts = [
					post("As given", given),
					...(bare !== given ? [post("Without ex/is/hm", bare)] : []),
				];
				const lines = [
					`The link: ${signature(given)}`,
					...(await postAndReport(
						rest,
						watches,
						ctx.channelId,
						posts,
					)),
					`I'll post any Message Update on these for ${WATCH_FOR}.`,
				];
				return reply(raw(lines.join("\n")));
			});
		},
	});
}

export function refreshCommand(rest: DiscordRest): Command {
	return command({
		name: "pictest refresh",
		docs: ownerDocs(
			"pictest refresh",
			"Asks Discord for fresh signed links (POST /attachments/refresh-urls), for the link as given and without its signature.",
		),
		args: { url: arg.words({ description: "an attachment link" }) },
		requires: OWNER,
		run: (_ctx, { url }) => {
			const given = linkAsTyped(url);
			const bare = unsigned(given);
			if (!bare) return reply("That isn't a web address.");
			return defer("public", async () => {
				const lines = [
					`The link: ${signature(given)}`,
					"As given:",
					...(await refreshLinks(rest, [given])),
					...(bare !== given
						? [
								"Without ex/is/hm:",
								...(await refreshLinks(rest, [bare])),
							]
						: []),
				];
				return reply(raw(lines.join("\n")));
			});
		},
	});
}

/** the channel and message ids in a message link; the channel is `here` without one */
function messageLinkIds(
	text: string,
	here: string,
): { channelId?: string; messageId?: string } {
	const ids = text.match(/\d{5,}/g) ?? [];
	return {
		messageId: ids[ids.length - 1],
		channelId: ids.length >= 2 ? ids[ids.length - 2] : here,
	};
}

export function flagsCommand(rest: DiscordRest, watches: Watches): Command {
	return command({
		name: "pictest flags",
		docs: {
			...ownerDocs(
				"pictest flags",
				"Shows a message's attachment flags and pictures now, then any Message Update on it for 15 minutes.",
			),
			args: { link: "message link" },
		},
		args: { link: arg.words({ description: "a message link" }) },
		requires: OWNER,
		run: (ctx, { link: text }) => {
			const { channelId, messageId } = messageLinkIds(
				text,
				ctx.channelId,
			);
			if (!messageId || !channelId)
				return reply("Give me a message link.");
			return defer("public", async () => {
				const m = await rest.call(
					"GET /channels/:channel/messages/:message",
					{ params: { channel: channelId, message: messageId } },
				);
				const now = describePictures(m);
				watches.watchMessage(
					messageId,
					ctx.channelId,
					`message ${messageId}`,
					now.join("\n"),
				);
				const lines = [
					`**message ${messageId} now**`,
					...now,
					`I'll post any Message Update on it for ${WATCH_FOR}.`,
				];
				return reply(raw(lines.join("\n")));
			});
		},
	});
}

export function watchCommand(watches: Watches): Command {
	return command({
		name: "pictest watch",
		docs: ownerDocs(
			"pictest watch",
			"For 15 minutes, shows the attachment flags of every message sent here with a file, when it's sent and at every Message Update.",
		),
		args: {},
		requires: OWNER,
		run: (ctx) => {
			watches.watchChannel(ctx.channelId, ctx.now() + WATCH_MS);
			return reply(
				`Watching this channel for ${WATCH_FOR}: send a message with a picture.`,
			);
		},
	});
}
