// Autodelete: rules that delete matching messages a while after they're sent, and the
// autopublish rules stored with them. apply-rules.ts applies them, in a background message
// hook (src/bot/framework/events.ts) that the running bot's parts are given to
// (applyingRules, src/bot/features/list.ts).

import { callOf, raw, slashGroup, type Feature } from "../../framework";
import type { DiscordRest } from "../../../transport/discord-rest";
import type { TimedEvents } from "../../../jobs/timed-events";
import type { UsageCounts } from "../../../observability/command-usage";
import { applyAutodelete, cancelAutodeleteOnPin } from "./apply-rules";
import { createPauseTracker } from "./pause";
import {
	autodeletePanel,
	autodeleteCommand,
	autodeleteArea,
	autodeleteListCommand,
} from "./panel";
import { autopublishAdd } from "./autopublish";
import { removedCommands } from "./removed";
import { setautodeletelimit } from "./owner";
import { docsPages } from "./docs";
import { autodeleteSetup, loadRules } from "./storage";

/** Autodelete's panel and commands, without applying the rules to messages (autodelete() adds that). */
export const autodeleteCommands: Feature = {
	name: "autodelete",
	settingsArea: autodeleteArea,
	commands: [
		autodeleteCommand,
		autopublishAdd,
		autodeleteListCommand,
		...removedCommands,
		// the owner's
		setautodeletelimit,
	],
	slashGroups: [
		slashGroup(
			"autopublish",
			"Publish new messages in an announcement channel automatically.",
		),
	],
	elements: [autodeletePanel],
	docsPages,
	setupCounts: [autodeleteSetup],
	async diagnose(ctx) {
		if (!(await loadRules(ctx.guild.id)).length) return undefined;
		return raw(
			`### Autodelete\n${(await callOf(ctx, autodeleteCommand)).markdown} shows each rule and says which ones can't delete, and why.`,
		);
	},
};

/**
 * The feature, applying the rules to every new message in a server (the bot's own and
 * webhooks' too), beside the command, and cancelling a pinned message's delete.
 */
export function autodelete(deps: {
	rest: Pick<DiscordRest, "call">;
	timedEvents: TimedEvents;
	usage: Pick<UsageCounts, "event">;
}): Feature {
	const pauses = createPauseTracker();
	return {
		...autodeleteCommands,
		events: {
			message: {
				ignored: true,
				background: true,
				async run(msg, ctx) {
					if (!ctx) return;
					cancelAutodeleteOnPin(msg, deps.timedEvents);
					await applyAutodelete(msg, {
						guilds: ctx.guilds,
						timedEvents: deps.timedEvents,
						pauses,
						usage: deps.usage,
						crosspost: async (channelId, messageId) => {
							await deps.rest.call(
								"POST /channels/:channel/messages/:message/crosspost",
								{
									params: {
										channel: channelId,
										message: messageId,
									},
								},
							);
						},
					});
				},
			},
		},
	};
}
