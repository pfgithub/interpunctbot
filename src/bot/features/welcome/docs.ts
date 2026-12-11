// /help/messages: the guide page for the welcome and goodbye messages.

import type { DocsPage } from "../../framework";

export const messagesPage: DocsPage = {
	path: "/help/messages",
	title: "Welcome and goodbye messages",
	summary: "Post a message when someone joins or leaves the server",
	body: `{Title|Welcome and goodbye messages}
{Interpunct} can post a message in a channel when someone joins your server, and another when someone leaves (or is kicked or banned).

{Heading|Set it up}
1. Make sure {Interpunct} can send messages in the channel, for example {Channel|welcome}.
2. Set the welcome message with {Command|messages set welcome}. Put {Code|\\{Mention\\}} where the new member should be mentioned and {Code|\\{Name\\}} where their name should go.
3. Set the goodbye message with {Command|messages set goodbye}.
4. To stop either one, use {Command|messages remove welcome} or {Command|messages remove goodbye}.

When you set a message, {Interpunct} shows a preview with its own name in place of the member's.

{Heading|What members see}
A new member sees, for example, "Welcome {Atmention|newbie} (newbie)!" in {Channel|welcome}, and only they are pinged. A goodbye message mentions the member too, but they've left, so they aren't notified.

{Heading|Commands}
{CmdSummary|messages set welcome}
{CmdSummary|messages remove welcome}
{CmdSummary|messages set goodbye}
{CmdSummary|messages remove goodbye}

{Heading|Common problems}
- Your @everyone, role or other mentions disappeared: only people with the Mention Everyone permission can put mentions in these messages.
- Nothing is posted: {Interpunct} lost permission to send messages in that channel, or the channel was deleted. Nothing tells you; set the message again to check.`,
};
