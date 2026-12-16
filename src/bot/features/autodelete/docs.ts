// Autodelete's guide: the panel (panel.ts) does everything, so the guide is the one page.

import type { DocsPage } from "../../framework";
import { DEFAULT_RULE_LIMIT } from "./storage";

export const docsPages: DocsPage[] = [
	{
		path: "/help/autodelete",
		panel: "autodelete",
		title: "Autodelete",
		summary:
			"Delete messages automatically: by channel, by who sent them, or by what they say",
		short: `{Title|Autodelete}
Autodelete rules make {Interpunct} delete messages a set time after they're sent. Use them for a channel that clears itself, to tidy up another bot's replies, or to keep a media channel free of chatter.

{Heading|Set it up}
1. Use {Command|autodelete}: a panel with your rules opens, only for you.
2. Press **Add a rule**. A rule is made of parts, each with its own menu:
- **Delete messages in**: some channels or categories, or every channel.
- **From**: some users, bots or roles, or anyone.
- **Which messages**: every message; chat only (messages without a link, a file or an embed, for a media channel); or messages that start with some text, like other bots' commands.
- **Delete after**: a time from the menu, or **Custom…** to type one, like {Code|90s} or {Code|2h 30m}.
- **Keep the messages of**: members with some roles, like your moderators.
3. The rule reads as a sentence below the parts. Press **Add the rule**.
4. Each rule shows as a card. A green card works; an orange one says what {Interpunct} is missing, usually the Manage Messages permission in a channel.

To change a rule, press its **Edit**: the same page opens, with **Delete this rule** at the top. With more than a few rules, the channel menu at the top shows only the rules that delete in one channel.

{Heading|Publish announcements}
{Interpunct} can publish every new message in an announcement channel to the servers that follow it. Use {Command|autopublish}, or **Publish announcements** in the panel, and choose the channels in its menu. Each channel shows in the panel as a card; its **Edit** opens the same page. To stop, take the channel out of the menu.

{Heading|What members see}
Their messages disappear after the time, with no notice. Members with Manage Messages in the channel can keep a message by putting {Code|\\{\\{DoNotDelete\\}\\}} in it. A message that is pinned before its time is up is kept. Chat in a media channel never deletes bots' messages.

{Heading|Commands}
{CmdSummary|autodelete}
{CmdSummary|autopublish}

{Heading|Common problems}
- Nothing is deleted: {Interpunct} needs Manage Messages in that channel. The rule's card turns orange and says where.
- "Paused in #channel": {Interpunct} couldn't delete messages there for a few minutes, so it stopped trying. Give it Manage Messages in the channel; the rule starts again by itself with the next message there.
- Messages aren't published: {Interpunct} needs Manage Messages in the announcement channel to publish others' messages. The card says so.
- Old messages stay: a rule only deletes messages sent after you add it.
- Messages that were already waiting to be deleted are still deleted after you delete a rule.
- "a server can have ${DEFAULT_RULE_LIMIT} rules": autopublish rules count too. Delete the ones you don't use, or ask on the support server: {Link|https://interpunct.info/support}`,
	},
];
