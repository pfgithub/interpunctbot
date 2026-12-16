// The logging topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/log",
		title: "Logging (removed)",
		summary: "Message logging was removed from inter·punct.",
		short: `{Title|Logging (removed)}
{Interpunct} no longer keeps a log of your server's messages. Logging was removed because of changes to Discord's policies. If you need a message log, use another bot.

Questions? Ask on the support server: {Link|https://interpunct.info/support}`,
	}),
];
