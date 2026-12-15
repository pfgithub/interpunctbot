// slowmode set: any slowmode, not only the values Discord's menu offers.

import { auditReason } from "../../../lib/text";
import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import { arg, command, fail, raw, reply } from "../../framework";

// a channel's type as a number: what the guild state holds
const TEXT_CHANNEL: number = ChannelType.GuildText;

/** Discord's longest slowmode, in seconds (6 hours). */
const MAX_SLOWMODE_SECONDS = 6 * 60 * 60;

export const slowmodeSet = command({
	name: "slowmode set",
	docs: {
		path: "/help/channels/slowmode/set",
		description:
			"Set a channel's slowmode to any time up to 6 hours, like 5s or 45m. Set it to 0s to turn slowmode off.",
		extendedDescription:
			'Discord\'s menu only offers a few values; this takes any time, rounded up to whole seconds. It works on text channels only. {Interpunct} needs Manage Channels.\n\n{Heading|Common problems}\n- "Slowmode can only be set on text channels." → Pick a text channel (not announcement, voice or forum).',
		examples: [
			"slowmode set {Channel|other} 45 minutes",
			"slowmode set {Channel|other} 1500ms",
		],
	},
	args: {
		channel: arg.channel({
			description: "The text channel to set slowmode in",
		}),
		duration: arg.duration({
			description:
				"How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)",
			autocomplete: false,
		}),
	},
	requires: { guild: true, runner: ["manage_channels"] },
	async run(ctx, { channel, duration }) {
		if (channel.type !== TEXT_CHANNEL)
			return fail("Slowmode can only be set on text channels.");
		// the server-wide check passed: the channel's overwrites can still take it away
		const perms = ctx.guilds.permissionsFor(
			ctx.guild.id,
			channel.id,
			ctx.user.id,
			ctx.user.roles,
		);
		if (perms === undefined || (perms & P.ManageChannels) === 0n)
			return fail(
				raw(
					`You need permission to Manage Channels in <#${channel.id}> to set its slowmode.`,
				),
			);
		const seconds = Math.ceil(duration / 1000);
		if (seconds > MAX_SLOWMODE_SECONDS)
			return fail("Slowmode can be at most 6 hours.");
		await ctx.discord.setSlowmode(
			channel.id,
			seconds,
			auditReason("Set", {
				id: ctx.user.id,
				name: ctx.user.displayName ?? ctx.user.name,
			}),
		);
		const result =
			seconds === 0
				? "turned off"
				: `set to ${durationFormat(seconds * 1000)}`;
		return reply(raw(`Slowmode for <#${channel.id}> ${result}.`), {
			tone: "success",
		});
	},
});
