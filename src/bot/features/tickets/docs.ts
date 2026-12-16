// The ticket guide pages: the topic page and the step-by-step setup.

import type { DocsPage } from "../../framework";

/** The step-by-step setup page. */
export const SETUP_PAGE = "/help/ticket/setup";

export const docsPages: DocsPage[] = [
	{
		path: SETUP_PAGE,
		title: "Ticket setup",
		summary:
			"Set up tickets step by step, from the category to the first test ticket.",
		short: `{Title|Ticket setup}

Everything is in one place: {Command|ticket}. You need Manage Server, Manage Channels and Manage Roles to open it: it makes channels and sets who can see them. The top of it says whether tickets work and, if not, what's missing.

{Heading|1. The category}
Each ticket is a channel in a category that only the member and your staff can see. Choose one in the menu, or press **Make one** and {Interpunct} makes a category only your staff and it can see. If a category's permissions are wrong for tickets, the panel says what's wrong and **Fix it** sets them.

{Heading|2. Your staff}
Pick the roles pinged when a member first writes in their ticket. Picking them also lets them see the category.

{Heading|3. The button}
Press **Post the button**, choose the channel where members ask for help, and write the button's text and the message above it. Members press it, and {Interpunct} answers them privately with a link to their new ticket. To change the message later, press **Change the button**: in the same channel, the message changes in place.

{Heading|4. Try it}
Press **Open a test ticket**, then close it with its Close button.

{Heading|Optional settings}
All on the same panel:
- **Transcripts**: a channel that gets a copy of every message sent in tickets, with its files (or press **Make one**). A file that Discord marks as sensitive is left out, and the copy says so.
- **Close tickets nobody wrote in**: after how long.
- **When a ticket closes**: how long its channel stays before it's deleted, whether members can close their own ticket, and whether they're told in a direct message.
- **Welcome message**: what the ticket starts with.
- **Question before it opens**: members answer it in a form, and the answer starts the ticket.
- {Bold|Turn tickets off} removes every ticket setting, after you confirm.

{Heading|Set up before the panel}
A server that set up tickets with the old commands may have two more things. The panel says so under its status, with a button to stop each (and to turn it back on):
- **An invitation message**: reacting to it opens a ticket, and it keeps working. To use only the button, post the button, then press **Stop the reactions**.
- **A logs channel**: it gets a line when a ticket opens, closes or is reopened. **Stop the logs** stops it; the transcripts have every message.

{Heading|Multiple ticket types}
Not yet. If you want this, ask in the {Link|https://interpunct.info/support|support server}.
`,
	},
	{
		path: "/help/ticket",
		panel: "tickets",
		title: "Tickets",
		summary: "Let members open a private channel to talk to your staff.",
		short: `{Title|Tickets}

Tickets give each member who asks for help their own private channel, which only they and your staff can see. A member clicks a button (or, on servers set up before the panel, reacts to an invitation message). {Interpunct} then creates a channel for them in a category you choose. When you're done, anyone in the ticket can close it.

{Heading|What members see}
- They click the button, or react to the invitation message. {Interpunct} opens a channel named ticket-(their user ID); with a reaction, it removes their reaction.
- If you set a question, they answer it in a form first, and their answer starts the ticket.
- The ticket starts with a mention of them and your welcome message (or a short one of {Interpunct}'s), with a Close button under it. If claiming is on, there's a Claim button too: a staff member presses it to say the ticket is theirs, and the first message then shows who claimed it.
- When they first write (or answer the question), {Interpunct} pings your staff roles in the ticket.
- Asking again while their ticket is open doesn't open a second one: {Interpunct} mentions them in the ticket they already have.
- When someone presses Close (or reacts 🗑️), {Interpunct} renames the channel to closing-… and says who closed it. It deletes the channel after the delete time (1 minute unless you change it). Until then, anyone in the ticket can press Reopen on that message to bring it back.

{Heading|Set it up}
Open {Command|ticket}: choose the category, the staff, and post the button. The step-by-step guide: {LinkDocs|/help/ticket/setup}.

{Heading|Commands}
{CmdSummary|ticket}

{Heading|Common problems}
- Nothing happens when a member clicks the button or reacts: {Interpunct} couldn't create the channel. Discord doesn't let a bot copy an overwrite for a permission it doesn't have. Check that {Interpunct} has:
  - View Channel and Manage Channels in the ticket category
  - every permission that the category's overwrites turn on
- "The ticket category is full" → Discord allows 50 channels in a category. Delete old tickets, or choose another category in {Command|ticket}.
- Your staff can't see new tickets: turn on View Channel in the staff role's overwrite on the category. A ticket copies the category's permissions when it's created, so tickets opened before the change keep the old ones.
- New tickets start with {Interpunct}'s short welcome: write your own in {Command|ticket}.
- A ticket stays as closing-…: press Reopen on its closed message to keep it, or Close (or react 🗑️) again to delete it.
- Close or 🗑️ does nothing: they only work in channels of the ticket category whose names start with ticket- or closing-, and only while tickets are set up.
- To turn tickets off, press {Bold|Turn tickets off} in {Command|ticket}.
`,
	},
];
