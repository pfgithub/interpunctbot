// View source: a message's markdown as a file, for anyone who can read its channel.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	fail,
	raw,
	reply,
	type Ctx,
	type FetchedMessage,
	type Response,
} from "../../framework";
import { permissionsIn } from "./permissions";

/** The user can read `m`'s channel and its history. */
export function canReadSource(ctx: Ctx, m: FetchedMessage): boolean {
	const need = P.ViewChannel | P.ReadMessageHistory;
	return (permissionsIn(ctx, m) & need) === need;
}

/** Why the user can't read `m`'s source, or undefined if they can. */
export function sourceRefusal(
	ctx: Ctx,
	m: FetchedMessage,
): Response | undefined {
	if (canReadSource(ctx, m)) return undefined;
	return fail(
		raw(
			`You need permission to Read Messages + Read Message History in <#${m.channelId}> in order to view the message source..`,
		),
	);
}

/** The source markdown as a file: privately from a slash command or button, else in the channel. */
export function source(ctx: Ctx, m: FetchedMessage): Response {
	return reply(
		{
			text: raw("Message source:"),
			files: [
				{
					name: "source.md",
					data: Buffer.from(m.content, "utf-8"),
					contentType: "text/markdown",
				},
			],
		},
		{ visibility: ctx.surface === "text" ? "public" : "private" },
	);
}
