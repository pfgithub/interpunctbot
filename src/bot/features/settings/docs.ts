// The settings' help page: what /settings shows and its General page.

import type { DocsPage } from "../../framework";

export const configurationPage: DocsPage = {
	path: "/help/configuration",
	title: "Configuration",
	summary:
		"One panel for everything inter·punct is set up with on your server.",
	panel: "general",
	short: `{Title|Configuration}
{Command|settings} opens a private panel with everything {Interpunct} is set up with on your server: welcome and goodbye messages, tickets, ranks, autodelete, saved replies and role buttons, each with where it stands and a → button that opens it. Changing them needs Manage Server.

Each part's own command opens its page directly too: {Command|ticket}, {Command|quickrank}, {Command|autodelete}, {Command|command}, {Command|panel}.

{Heading|General}
The General page has the settings for the whole bot:
- The prefix for text commands. The default is {Code|ip!}, and mentioning {Interpunct} always works too.
- Who sees error messages from text commands, and who is told about commands that don't exist.
- Fun commands and games, on or off.

{Heading|Common problems}
- You forgot the prefix: mention {Interpunct} and type settings, like {Code|@inter·punct settings}.
- A text command does nothing: error messages may be hidden. Turn them back on in General.
- Slash commands always show their errors to the person who used them, whatever these settings say.`,
};
