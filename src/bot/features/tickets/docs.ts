// The ticket guide pages: the topic page and the step-by-step setup.

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/help/ticket/setup",
		title: "Ticket setup",
		summary:
			"Set up tickets step by step, from the category to the first test ticket.",
		body: `{Title|Ticket setup}

This guide sets up tickets from nothing. You need Manage Server (or the bot manager role) to run the ticket commands.

{Heading|1. Create the ticket category}
Create a category for tickets, for example TICKETS. {Interpunct} creates every ticket channel inside it. Each ticket copies the category's overwrites when it's created and adds one for the member who opened it.

{Interpunct} must itself have every permission that the category's overwrites turn on, or Discord refuses to create the ticket. Giving {Interpunct} Administrator avoids this.

Set the overwrites in the category's Edit Category → Permissions:
- @everyone: turn off View Channel. Don't turn off Send Messages: members need it in their ticket.
- {Interpunct} (its own role): turn on View Channel and Manage Channels.
- Your staff role, for example {Role|Moderators}: turn on View Channel, so staff see every ticket.

{Heading|2. Tell inter·punct about the category}
{ExampleUserMessage|ticket category TICKETS}
Give the category's name (any capitalization) or its ID; with the slash command, pick the category. {Interpunct} checks the permissions from step 1 and tells you what to change if something is wrong.

{Heading|3. Post the invitation}
In the channel where members should open tickets, for example {Channel|support}, post a button:
{ExampleUserMessage|createticketbtn Open a ticket}
Members click it, and {Interpunct} answers them privately with a link to their new ticket. Click it once to open a test ticket, then skip to step 6.

Or use a message that members react to. Post it, for example:
{ExampleUserMessageNoPfx|React 📬 to open a ticket.}
In that channel, {Interpunct} needs View Channel, Read Message History, Add Reactions and Manage Messages (to remove members' reactions).

{Heading|4. Set the invitation message}
Right click (or tap and hold) the invitation message, select Copy Message Link, and paste it:
{ExampleUserMessage|ticket invitation https://discord.com/channels/…}

{Heading|5. Pick the reaction}
React to the invitation message with the emoji you want, for example 📬. Because yours is the first reaction, {Interpunct} adds the same reaction, removes yours and opens a ticket for you: that's your test ticket. Any reaction on the invitation message opens a ticket, so members only need to click the one that's there.

{Heading|6. Set the welcome message}
{ExampleUserMessage|ticket welcome Please describe your request. A moderator will be with you soon.}
{Interpunct} sends it at the top of every new ticket, after a mention of the member who opened it.

Tickets are ready. Close your test ticket with the Close button on its first message.

{Heading|Optional settings}
- Keep a copy of every message sent in tickets: {Command|ticket transcripts}
- Mention your staff when the member writes their first message: {Command|ticket ping}
- Close tickets the member never wrote in: {Command|ticket autoclose}
- Change how long a closed ticket stays before it's deleted (1 minute by default): {Command|ticket deletetime}
- Stop members from closing their own ticket once they've written in it: {Command|ticket creatorcanclose}
- Stop DMing members when their ticket is closed (on by default): {Command|ticket dmonclose}

{Heading|Check your setup}
{Command|ticket diagnose} tells you the next step that's missing.

{Heading|Multiple ticket types}
Not yet. If you want this, ask in the {Link|https://interpunct.info/support|support server}.
`,
	},
	{
		path: "/help/ticket",
		title: "Tickets",
		summary: "Let members open a private channel to talk to your staff.",
		body: `{Title|Tickets}

Tickets give each member who asks for help their own private channel, which only they and your staff can see. A member clicks a button or reacts to an invitation message. {Interpunct} then creates a channel for them in a category you choose. When you're done, anyone in the ticket can close it.

{Heading|What members see}
- They click the button, or react to the invitation message. {Interpunct} opens a channel named ticket-(their user ID); with a reaction, it removes their reaction.
- The ticket starts with a mention of them and your welcome message, with a Close button under it.
- Asking again while their ticket is open doesn't open a second one: {Interpunct} mentions them in the ticket they already have.
- When someone presses Close (or reacts 🗑️), {Interpunct} renames the channel to closing-… and says who closed it. It deletes the channel after the delete time (1 minute unless you change it).

{Heading|Set it up}
Follow the step-by-step guide: {LinkDocs|/help/ticket/setup}. In short:
1. Create a category that @everyone can't see and {Interpunct} can, and run {Command|ticket category}.
2. Post a button with {Command|createticketbtn}, or post an invitation message and run {Command|ticket invitation} with its link.
3. Set the welcome message with {Command|ticket welcome}.

{Heading|Commands}
{CmdSummary|ticket category}
{CmdSummary|createticketbtn}
{CmdSummary|ticket invitation}
{CmdSummary|ticket welcome}
{CmdSummary|ticket transcripts}
{CmdSummary|ticket ping}
{CmdSummary|ticket autoclose}
{CmdSummary|ticket deletetime}
{CmdSummary|ticket creatorcanclose}
{CmdSummary|ticket dmonclose}
{CmdSummary|ticket diagnose}
{CmdSummary|ticket disable}

{Heading|Common problems}
- Nothing happens when a member clicks the button or reacts: {Interpunct} couldn't create the channel. Discord doesn't let a bot copy an overwrite for a permission it doesn't have. Check that {Interpunct} has:
  - View Channel and Manage Channels in the ticket category
  - every permission that the category's overwrites turn on
- "The ticket category is full" → Discord allows 50 channels in a category. Delete old tickets, or set another category with {Command|ticket category}.
- Your staff can't see new tickets: turn on View Channel in the staff role's overwrite on the category. A ticket copies the category's permissions when it's created, so tickets opened before the change keep the old ones.
- The ticket says "No join message has been set": set one with {Command|ticket welcome}.
- A ticket stays as closing-…: press Close or react 🗑️ again.
- Close or 🗑️ does nothing: they only work in channels of the ticket category whose names start with ticket- or closing-, and only while tickets are set up.
- To turn tickets off, use {Command|ticket disable}.
`,
	},
];
