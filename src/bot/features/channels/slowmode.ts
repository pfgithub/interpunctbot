// /slowmode: any slowmode, not only the values Discord's menu offers, in this channel or
// another, with Undo (back to what it was). The old `slowmode set` says where it went.

import { auditReason } from "../../../lib/text";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import type { ChannelId } from "../../../lib/snowflake";
import {
	arg,
	button,
	callOf,
	command,
	fail,
	markup,
	message,
	moved,
	raw,
	reply,
	route,
	runnerHasIn,
	update,
	type Command,
	type Ctx,
	type InServer,
	type Response,
} from "../../framework";

/** Discord's longest slowmode, in seconds (6 hours). */
const MAX_SLOWMODE_SECONDS = 6 * 60 * 60;

const managing: InServer = { guild: true, runner: ["manage_channels"] };

/** "off", "45 minutes" */
const shown = (seconds: number) =>
	seconds === 0 ? "off" : durationFormat(seconds * 1000);

/** Why the runner can't change `channel`'s slowmode, or undefined if they can. */
function refusal(ctx: Ctx, channel: ChannelId): Response | undefined {
	// the server-wide check passed: the channel's overwrites can still take it away
	if (!runnerHasIn(ctx, channel, P.ManageChannels))
		return fail(
			raw(
				`You need permission to Manage Channels in <#${channel}> to set its slowmode.`,
			),
		);
	return undefined;
}

/** Sets it, with who did it in the audit log. */
async function setSlowmode(ctx: Ctx, channel: ChannelId, seconds: number) {
	await ctx.discord.setSlowmode(
		channel,
		seconds,
		auditReason("Set", {
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name,
		}),
	);
}

export const slowmode: Command = command({
	name: "slowmode",
	docs: {
		args: { duration: "time", channel: "channel" },
		path: "/help/channels/slowmode",
		description:
			"Set the slowmode of this channel or another to any time up to 6 hours, like 5s or 45m.",
		extendedDescription:
			'Discord\'s menu only offers a few values; this takes any time, rounded up to whole seconds. Set it to 0s to turn slowmode off. **Undo** under the answer puts back the slowmode it had. It works on text channels only. You need Manage Channels in the channel.\n\n{Heading|Common problems}\n- "Slowmode can only be set on text channels." → Pick a text channel (not announcement, voice or forum).',
		examples: ["slowmode 45 minutes", "slowmode 5s {Channel|other}"],
	},
	args: {
		duration: arg.duration({
			description:
				"How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)",
		}),
		channel: arg.optional(
			arg.channel({
				description:
					"The text channel to set slowmode in (leave empty for this one)",
			}),
		),
	},
	requires: managing,
	async run(ctx, { channel: given, duration }) {
		const channel = given ?? ctx.guilds.channel(ctx.channelId);
		if (!channel || channel.type !== ChannelType.GuildText)
			return fail("Slowmode can only be set on text channels.");
		const refused = refusal(ctx, channel.id);
		if (refused) return refused;
		const seconds = Math.ceil(duration / 1000);
		if (seconds > MAX_SLOWMODE_SECONDS)
			return fail("Slowmode can be at most 6 hours.");
		const before = (await ctx.discord.fetchChannel(channel.id))?.slowmode;
		await setSlowmode(ctx, channel.id, seconds);
		const text = raw(
			seconds === 0
				? `Slowmode in <#${channel.id}> is off now.`
				: `Slowmode in <#${channel.id}> is ${shown(seconds)} now.`,
		);
		return reply(
			before === undefined || before === seconds
				? message(text)
				: message(text, [
						[
							button({
								label: "Undo",
								style: "secondary",
								customId: undoRoute.id(
									channel.id,
									String(before),
								),
							}),
						],
					]),
			{
				tone: "success",
				// the channel sees slowmode in its message box; text commands answer there
				visibility: ctx.surface === "text" ? "public" : "private",
			},
		);
	},
});

/** Undo: the slowmode the channel had before (`SLOWMODE|<channel>|<seconds>`). */
export const undoRoute = route<
	{ channel: ChannelId; seconds: number },
	InServer
>({
	prefix: "SLOWMODE",
	requires: managing,
	parse: ([channel, seconds]) => {
		const n = Number(seconds);
		return channel &&
			Number.isInteger(n) &&
			n >= 0 &&
			n <= MAX_SLOWMODE_SECONDS
			? // the channel id the bot put in its own custom_id
				{ channel: channel as ChannelId, seconds: n }
			: undefined;
	},
	async handle(ctx, { channel, seconds }) {
		const refused = refusal(ctx, channel);
		if (refused) return refused;
		await setSlowmode(ctx, channel, seconds);
		return update(
			message(
				raw(`Slowmode in <#${channel}> is back to ${shown(seconds)}.`),
				[],
			),
		);
	},
});

export const removedCommands: Command[] = [
	moved(
		"slowmode set",
		async (ctx) =>
			markup`Use ${await callOf(ctx, slowmode)} in the channel, with the time.`,
	),
];
