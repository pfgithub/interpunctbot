// Every locale's catalog: the framework's strings and each feature's, put together
// (src/bot/framework/i18n.ts). English is the only locale, and the one used when a
// user's or a server's locale has no catalog.

import { env } from "../env";
import { keyedCatalog, type Catalog } from "./framework/i18n";
import { setRenderOptions } from "./framework/markup";
import { en as framework } from "./framework/strings.en";
import { stringsEn as autoban } from "./features/autoban";
import { stringsEn as autodelete } from "./features/autodelete";
import { stringsEn as channels } from "./features/channels";
import { stringsEn as customCommands } from "./features/custom-commands";
import { stringsEn as debug } from "./features/debug";
import { stringsEn as emoji } from "./features/emoji";
import { stringsEn as fun } from "./features/fun";
import { stringsEn as games } from "./features/games";
import { stringsEn as help } from "./features/help";
import { stringsEn as logging } from "./features/logging";
import { stringsEn as msgtools } from "./features/msgtools";
import { stringsEn as panels } from "./features/panels";
import { stringsEn as pinbottom } from "./features/pinbottom";
import { stringsEn as quickrank } from "./features/quickrank";
import { stringsEn as settings } from "./features/settings";
import { stringsEn as speedrun } from "./features/speedrun";
import { stringsEn as styles } from "./features/styles";
import { stringsEn as tickets } from "./features/tickets";
import { stringsEn as welcome } from "./features/welcome";

export const en: Catalog = keyedCatalog(
	{
		framework,
		autoban,
		autodelete,
		channels,
		customCommands,
		debug,
		emoji,
		fun,
		games,
		help,
		logging,
		msgtools,
		panels,
		pinbottom,
		quickrank,
		settings,
		speedrun,
		styles,
		tickets,
		welcome,
	} satisfies Catalog,
	{ args: env.stringsRecordDir !== undefined },
);

// the tests' pseudo-locale: every text of the catalog in ⟦ ⟧, so a test can find words the
// bot shows that don't come from a catalog (tests/scenarios/pseudo-locale.test.ts)
if (env.testPseudoLocale)
	setRenderOptions({ entry: { open: "⟦", close: "⟧" } });

/**
 * The catalog for a Discord locale ("en-US", "fr"): English for every locale today.
 */
export function catalogFor(locale: string | undefined): Catalog {
	void locale;
	return en;
}
