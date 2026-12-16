// /help/messages: the guide page for the welcome and goodbye messages.

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/messages",
		panel: "welcome",
		title: "Welcome and goodbye messages",
		summary: "Post a message when someone joins or leaves the server",
		short: `{Title|Welcome and goodbye messages}
{Interpunct} can post a message in a channel when someone joins your server, and another when someone leaves (or is kicked or banned).

{Heading|Set it up}
1. Use {Command|messages}: a panel shows both messages, on or off.
2. Press **Edit** next to one: choose the channel and write the message. Put {Code|\\{Mention\\}} where the member should be mentioned and {Code|\\{Name\\}} where their name should go. It can be several lines.
3. **Preview** shows the whole message, with you as the member.

A message is on when it has a channel and text. To turn one off, clear its channel or its text: the other is kept for later. Whatever you save is kept, even unfinished; the panel says what's missing.

{Heading|What members see}
A new member sees, for example, "Welcome {Atmention|newbie} (newbie)!" in {Channel|welcome}, and only they are pinged. The message is exactly what you wrote: {Interpunct} adds nothing to it. A goodbye message mentions the member too, but they've left, so they aren't notified.

{Heading|Commands}
{CmdSummary|messages}

{Heading|Common problems}
- "I can't send messages in #channel" or "I can't see #channel" under a message in the panel: give {Interpunct} View Channel and Send Messages in that channel, or choose another one.
- "2 members joined without it": {Interpunct} couldn't post the message for them (the channel was deleted, or it lost its permissions there). It doesn't try again for them. Fix what the panel says; the note goes away when the next message is posted, or when you save the message.
- Your @everyone, role or other mentions disappeared: only people with the Mention Everyone permission can put mentions in these messages.
- To put a mention or a custom emoji in a message: send it in any channel, right-click the message (long-press on mobile), Copy Text, and paste it into the form.`,
	}),
];
