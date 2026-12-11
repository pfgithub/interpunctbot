// Autodelete's docs pages that aren't a command's: the guide, and a page per kind of rule
// (on slash each kind is its own subcommand; on text they are words of `autodelete add`).

import type { Feature } from "../../framework";

type DocsPages = NonNullable<Feature["docsPages"]>;

/** A page for one kind of rule: what it does, the text example and what can go wrong. */
function kindPage(opts: {
	kind: string;
	summary: string;
	description: string;
	example: string;
	problems?: string;
}): DocsPages[number] {
	return {
		path: "/help/autodelete/add/" + opts.kind,
		title: "autodelete add " + opts.kind,
		summary: opts.summary,
		body: `{Title|autodelete add ${opts.kind}}
${opts.summary}. ${opts.description}

- With the slash command, use {Code|/autodelete add ${opts.kind}} and fill in its options.
- In the text form, use {Command|autodelete add}: the time, then {Code|${opts.kind}}, then what it covers.

{Heading|Example}
{ExampleUserMessage|${opts.example}}
{ExampleBotMessage|{Atmention|you}, {Emoji|success} These types of messages will be automatically deleted after 1 second.
> To remove this rule, \`ip!autodelete remove 1\`}${
			opts.problems
				? `

{Heading|Common problems}
${opts.problems}`
				: ""
		}`,
	};
}

export const docsPages: DocsPages = [
	{
		path: "/help/autodelete",
		title: "Autodelete",
		summary:
			"Delete messages automatically by channel, user, role or prefix",
		body: `{Title|Autodelete}
Autodelete rules make {Interpunct} delete messages a set time after they're sent. Use them for a channel that clears itself, to tidy up another bot's replies, or to keep a media channel free of chatter. A rule covers one of these:
- every message in a channel
- every message from one user, or from members with a role
- every message that starts with some text
- messages without links or files in a channel

{Heading|Set it up}
1. Give {Interpunct} the Manage Messages permission in the channels the rule will cover (Server Settings → Roles, or the channel's permissions).
2. Add a rule with {Command|autodelete add}. Say what it covers and how long to wait, like 10s, 5m or 1h.
3. Check your rules with {Command|autodelete list}. Each rule has a number.
4. To stop a rule, use {Command|autodelete remove} with its number.

For example, to make {Channel|3s-delete} clear itself, add a channel rule for {Channel|3s-delete} with the time 3s. To delete {Atmention|Mee6}'s messages after 10 seconds, add a user rule for {Atmention|Mee6} with the time 10s.

{Heading|What members see}
Their messages disappear after the time, with no notice. Members with Manage Messages in the channel can keep a message by putting {Code|\\{\\{DoNotDelete\\}\\}} in it. A message that is pinned before its time is up is kept.

{Heading|Commands}
{CmdSummary|autodelete add}
{LinkSummary|/help/autodelete/add/channel}
{LinkSummary|/help/autodelete/add/user}
{LinkSummary|/help/autodelete/add/role}
{LinkSummary|/help/autodelete/add/prefix}
{LinkSummary|/help/autodelete/add/textonly}
{CmdSummary|autodelete list}
{CmdSummary|autodelete remove}
{CmdSummary|autopublish add}

{Heading|Common problems}
- Nothing is deleted: {Interpunct} needs Manage Messages in that channel. If it's missing for a few minutes, the rule pauses in that channel and {Command|autodelete list} shows it as paused. Give {Interpunct} Manage Messages again and the rule resumes by itself with the next matching message.
- Old messages stay: a rule only deletes messages sent after you add it.
- A user, role or prefix rule deletes in every channel. To limit a rule to one channel, use a channel rule.
- Messages that were already waiting to be deleted are still deleted after you remove a rule.
- "This server has reached its autodelete limit": a server can have 30 rules (autopublish rules count too). Remove the ones you don't use, or ask on the support server: {Link|https://interpunct.info/support}`,
	},
	kindPage({
		kind: "channel",
		summary: "Delete every message in a channel a set time after it's sent",
		description:
			"This includes messages from bots, webhooks and {Interpunct} itself. The channel can be a text channel or a voice channel's chat. {Interpunct} needs Manage Messages in that channel.",
		example: "autodelete add 1s channel #auto",
		problems:
			'- "needs permission to `Manage Messages` in #channel" → Give {Interpunct} Manage Messages in that channel, and check the channel\'s overwrites.',
	}),
	kindPage({
		kind: "user",
		summary:
			"Delete every message from one user or bot, in every channel, after a set time",
		description:
			"Use it to clean up another bot's replies, like {Atmention|Mee6}'s. {Interpunct} needs Manage Messages in the channels where that user posts.",
		example: "autodelete add 1s user @Mee6",
	}),
	kindPage({
		kind: "role",
		summary:
			"Delete every message from members with a role, in every channel, after a set time",
		description:
			"Webhook messages have no roles, so a role rule never deletes them. {Interpunct} needs Manage Messages in the channels where those members post.",
		example: "autodelete add 1s role @muted",
	}),
	kindPage({
		kind: "prefix",
		summary:
			"Delete messages that start with certain text, in every channel, after a set time",
		description:
			"The text must match exactly, including upper and lower case. Use it to remove links from a site, like https://tenor.com/. {Interpunct} needs Manage Messages in the channels where those messages are sent.",
		example: "autodelete add 1s prefix https://tenor.com/",
	}),
	kindPage({
		kind: "textonly",
		summary:
			"Delete messages without links, files or embeds in a channel after a set time",
		description:
			"Use it to keep a media channel for media. A message is kept if it has any of these:\n- an attachment, an embed or a button\n- a link (http:// or https://)\n\nMessages from bots are never deleted by this rule. {Interpunct} needs Manage Messages in that channel.",
		example: "autodelete add 1s textonly #media",
	}),
];
