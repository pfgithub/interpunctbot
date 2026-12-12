// Autodelete's guide: the panel (panel.ts) does everything, so the guide is the one page.

import type { Feature } from "../../framework";

type DocsPages = NonNullable<Feature["docsPages"]>;

export const docsPages: DocsPages = [
	{
		path: "/help/autodelete",
		title: "Autodelete",
		summary:
			"Delete messages automatically by channel, user, role or prefix",
		body: `{Title|Autodelete}
Autodelete rules make {Interpunct} delete messages a set time after they're sent. Use them for a channel that clears itself, to tidy up another bot's replies, or to keep a media channel free of chatter. A rule covers one of these:
- every message in some channels
- chat in a media channel: messages without a link or a file
- the messages of some users or bots
- the messages of members with some roles
- messages that start with some text, like other bots' commands

{Heading|Set it up}
1. Use {Command|autodelete}: a panel with your rules opens, only for you.
2. Pick what to delete in **Add a rule**. Choose the channels (or users, roles or text): you get a rule for each. Pick how long to wait.
3. Optional: keep the messages of some roles (your moderators, say), or limit a user, role or text rule to some channels.
4. Each rule shows as a card. A green card works; an orange one says what {Interpunct} is missing, usually the Manage Messages permission in a channel.

To change a rule's time or where it deletes, press its **Edit**. To remove it, tick **Remove this rule** there. With more than a few rules, the channel menu at the top shows only the rules that delete in one channel.

{Heading|What members see}
Their messages disappear after the time, with no notice. Members with Manage Messages in the channel can keep a message by putting {Code|\\{\\{DoNotDelete\\}\\}} in it. A message that is pinned before its time is up is kept. Chat in a media channel never deletes bots' messages.

{Heading|Commands}
{CmdSummary|autodelete}
{CmdSummary|autopublish add}

{Heading|Common problems}
- Nothing is deleted: {Interpunct} needs Manage Messages in that channel. The rule's card turns orange and says where. Once {Interpunct} has the permission again, the rule works again by itself.
- Old messages stay: a rule only deletes messages sent after you add it.
- Messages that were already waiting to be deleted are still deleted after you remove a rule.
- "a server can have 30 rules": autopublish rules count too. Remove the ones you don't use, or ask on the support server: {Link|https://interpunct.info/support}`,
	},
];
