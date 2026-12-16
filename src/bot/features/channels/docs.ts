// The channels topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/channels",
		title: "Channels",
		summary:
			"Purge messages, set any slowmode, send to several channels, keep a message at the bottom",
		short: `{Title|Channels}
Tools for keeping channels tidy: delete a batch of messages, set a slowmode Discord's menu doesn't offer, post one message in several channels, and keep a message at the bottom of a channel.

{Heading|Commands}
{CmdSummary|purge}
{CmdSummary|slowmode set}
{CmdSummary|send}
{CmdSummary|pinbottom}
{CmdSummary|spoiler}

{Heading|Related}
{LinkSummary|/help/autodelete}
{LinkSummary|/help/messages}

{Heading|Common problems}
- {Command|purge} does nothing or fails: {Interpunct} needs Manage Messages in the channel.
- {Command|slowmode set} fails: {Interpunct} needs Manage Channels, and the slowmode can be at most 6 hours.
- {Command|send} or {Command|pinbottom} skips a channel: {Interpunct} needs to see the channel and send messages in it.`,
	}),
];
