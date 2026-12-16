// The logging feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md } from "../../framework/i18n";

export const en = defineCatalog({
	/** what every old log command (and `settings logging`) answers after "isn't a command anymore." */
	// prettier-ignore
	gone: md`I stopped keeping message logs when Discord's rules for them changed, so there's nothing to download, reset or turn on or off. If you need a message log, another bot can keep one.`,
	/** the logging topic page (docs markup) */
	page: {
		title: "Logging (removed)",
		summary: "Message logging was removed from inter·punct.",
		short: `{Title|Logging (removed)}
{Interpunct} no longer keeps a log of your server's messages. Logging was removed because of changes to Discord's policies. If you need a message log, use another bot.

Questions? Ask on the support server: {Link|https://interpunct.info/support}`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		logging: typeof en;
	}
}
