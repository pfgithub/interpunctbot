import { env } from "../env";
import { confirmMarkup } from "./markup/functions";
import { globalDocs } from "./registry";

/**
 * Outside production: checks every registered page's markup (confirmMarkup), so a page with
 * an unknown function or wrong arguments stops the bot at startup. Run before docs
 * registration closes.
 */
export function confirmAllDocs(): void {
	if (env.production) return;
	for (const page of Object.values(globalDocs)) {
		if (!page) continue;
		confirmMarkup(page.body);
		if (page.more !== undefined) confirmMarkup(page.more);
		confirmMarkup(page.summaries.title);
		confirmMarkup(page.summaries.usage);
		confirmMarkup(page.summaries.description);
	}
}
