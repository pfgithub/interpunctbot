// The ticket guide pages: the topic page and the step-by-step setup.

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/help/ticket/setup",
		title: "Ticket Setup",
		summary: "ticket setup tutorial thing",
		body: `{Title|Ticket Setup}
	
{Heading|Basic Setup}
To set up tickets, you need 1 empty category and optionally 1-3 channels for logging. Something like this:
{Screenshot|https://i.imgur.com/FZ9zOrP.png}

Configure the permissions of the category to not allow @everyone to view. Make sure {Interpunct} still has permission to view it though. Like this:
{Screenshot|https://i.imgur.com/IgmAku7.png}
You can also add in any additional permissions you need, for example if you want {Atmention|✅︎ Score Verifiers} to be allowed to help with tickets, also set:
{Screenshot|https://i.imgur.com/sVMfxgF.png}

Once you have the category set up, tell Interpunct about it.
{ExampleUserMessage|ticket category RANK REQUESTS}
If anything is wrong, {Interpunct} will tell you what needs changing.

Now, create an invitation message. Users will react to this message to create a ticket. Something like this:
{ExampleUserMessageNoPfx|{Blockquote|React {Emoji|📬} to request a rank.}
{Reaction|📬|1}}
Right click or Tap and Hold on the invitation message and select "Copy Message Link". Desktop screenshot:
{Screenshot|https://i.imgur.com/IXXmWvX.png}

Paste it like this:
{ExampleUserMessage|ticket invitation (paste)https://discordapp.com/channels/407693624374067201/413910491484913675/737920767559335976}
If anything is wrong, {Interpunct} will tell you what needs changing.

Next, set a welcome message:
{ExampleUserMessage|ticket welcome Send messages here}

Tickets are set up. To try it out, click the reaction on your invitation message. If you haven't added one yet, add one and then click it after {Interpunct} replaces it.

{Heading|Transcripts}
{Blockquote|To keep a record of tickets, set a transcripts channel. Every message sent in a ticket, with its attachments, is copied there:
{Screenshot|https://i.imgur.com/LtH2SvF.png}
{ExampleUserMessage|ticket transcripts {Channel|ticket-transcripts}}}

{Heading|Additional configuration}

{Heading|Automatically close blank tickets}
{Blockquote|If someone makes a ticket but never sends anything, you can configure {Interpunct} to delete it automatically.
{ExampleUserMessage|ticket autoclose 15min}
Tickets where someone has sent a message will never be closed automatically.}

{Heading|Ping after someone types in a ticket}
{Blockquote|{ExampleUserMessage|ticket ping {Atmention|✅︎ Score Verifiers}}
{Screenshot|https://i.imgur.com/T1OTfUc.png}}

{Heading|Multiple ticket types}
Not yet. If you want this, ask in the {Link|https://interpunct.info/support|support server}.
`,
	},
	{
		path: "/help/ticket",
		title: "Tickets",
		summary: "creating tickets and stuff",
		body: `{Title|Tickets}

{Interpunct} can tickets.

{Heading|Notable Features}

- In-discord transcripts
- Reaction controls (One reaction to create a ticket, one to close and save the transcript.)
- Automatic Ping (ping after someone sends a message)
- Automatic Close (close if no one sends anything)

{Heading|Setup}
{LinkDocs|/help/ticket/setup}

{Heading|Commands}
{CmdSummary|ticket category}
{CmdSummary|ticket invitation}
{CmdSummary|ticket welcome}
{CmdSummary|ticket transcripts}
{CmdSummary|ticket ping}
{CmdSummary|ticket autoclose}
{CmdSummary|ticket deletetime}
{CmdSummary|ticket creatorcanclose}
{CmdSummary|ticket dmonclose}
{CmdSummary|ticket disable}

To disable tickets, delete the invitation message and the ticket category.
`,
	},
];
