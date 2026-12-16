// The settings' help page: what /settings shows and its General page.

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/configuration",
		title: "Configuration",
		summary:
			"One panel for everything inter·punct is set up with on your server.",
		panel: "general",
		short: `{Title|Configuration}
{Command|settings} opens a private panel with everything {Interpunct} is set up with on your server. Each part shows where it stands, and its → button opens it:
- Welcome and goodbye messages
- Tickets
- Ranks
- Autodelete
- Messages kept at the bottom
- Autoban
- Saved replies
- Role buttons
- General

Changing them needs Manage Server.

Each part's own command opens its page directly too: {Command|messages}, {Command|ticket}, {Command|quickrank}, {Command|autodelete}, {Command|pinbottom}, {Command|autoban}, {Command|command}, {Command|panel}.

{Heading|General}
The General page has the settings for the whole bot:
- The prefix for text commands. The default is {Code|ip!}, and mentioning {Interpunct} always works too.
- Who sees error messages from text commands, and who is told about commands that don't exist.
- Fun commands and games, on or off.

{Heading|Common problems}
- You forgot the prefix: mention {Interpunct} and type settings, like {Code|@inter·punct settings}.
- A text command does nothing: error messages may be hidden. Turn them back on in General.
- Slash commands always show their errors to the person who used them, whatever these settings say.`,
	}),
];
