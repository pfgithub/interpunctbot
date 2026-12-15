// `ip!styles`: posts one sample of every message feature the bot uses or plans to use
// (plans/ux-style.md section 1 and DF1–DF14), so the owner can compare Discord's own
// styling with the demo's (demo/ui) and copy it, with a test bot in a real server, so it
// is in the bot. A hidden text command in the fun category: no slash command, not on the
// website, and off when fun is turned off.
// demo/README.md ("Matching Discord's styling") has the capture guide.

import {
	arg,
	command,
	type Feature,
	defer,
	md,
	raw,
	reply,
	type GuildCtx,
} from "../../framework";
import { beforeCommand, code } from "../../framework/naming";
import { nullProto } from "../../../lib/safekeys";
import { funOn, type Topic } from "./common";
import { buttonsTopic } from "./components";
import { embedsTopic } from "./embeds";
import { ERRORS, errorSample } from "./errors";
import { errorsPanel, errorsTopic } from "./errors-panel";
import { gamesTopic } from "./games";
import { interactionsPanel, interactionsTopic } from "./interactions";
import { layoutsTopic } from "./layouts";
import { repliesTopic } from "./replies";
import { sampleRoute } from "./route";
import { markdownTopic, mentionsTopic } from "./text";

/** In the order the list shows them. */
const TOPICS = {
	markdown: markdownTopic,
	mentions: mentionsTopic,
	replies: repliesTopic,
	embeds: embedsTopic,
	buttons: buttonsTopic,
	layouts: layoutsTopic,
	interactions: interactionsTopic,
	games: gamesTopic,
	errors: errorsTopic,
} satisfies { [name: string]: Topic };
type TopicName = keyof typeof TOPICS;

function names<T extends string>(all: readonly T[]): { [n in T]: string } {
	const out = nullProto<{ [n in T]: string }>();
	for (const n of all) out[n] = n;
	return out;
}

async function list(ctx: GuildCtx) {
	const prefix = beforeCommand(await ctx.guild.settings.getPrefix()); // requires a server
	const lines = Object.entries(TOPICS).map(
		([name, t]) => md`- ${code(prefix + "styles " + name)}: ${t.summary}`,
	);
	return reply(
		lines.reduce(
			(all, l) => md`${all}\n${l}`,
			raw(
				"**Message styles**: one sample of every kind of message I send, to compare with the demo. Send one of these to post its samples here:",
			),
		),
	);
}

const styles = command({
	name: "styles",
	slash: false,
	docs: {
		path: "/help/fun/styles",
		usage: "styles {Optional|topic} {Optional|error}",
		description:
			"Post one sample of each kind of message, button and layout, to compare how Discord shows them.",
		extendedDescription:
			"Without a topic, {Interpunct} lists the topics. With one, it posts that topic's samples in the channel, each labelled with what it shows. The buttons on the samples work. With the errors topic, an error kind shows that error as the reply to the command.",
		hidden: true,
		examples: [{ in: "styles", out: "the list of topics" }],
	},
	args: {
		topic: arg.optional(
			arg.oneOf({
				description: "What to post samples of",
				values: names(Object.keys(TOPICS) as TopicName[]),
			}),
		),
		error: arg.optional(
			arg.oneOf({
				description: "With the errors topic: the error to answer with",
				values: names(ERRORS),
			}),
		),
	},
	requires: funOn,
	run(ctx, { topic, error }) {
		if (!topic) return list(ctx);
		if (error) {
			if (topic !== "errors")
				return reply(raw("Only the errors topic takes an error kind."));
			return errorSample(ctx, error);
		}
		// typing while the samples are posted; the topic's own answer comes last
		return defer("public", () => TOPICS[topic].post(ctx));
	},
});

export const stylesGallery: Feature = {
	name: "styles",
	commands: [styles],
	routes: [sampleRoute],
	elements: [interactionsPanel, errorsPanel],
};
