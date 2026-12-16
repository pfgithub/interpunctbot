// The custom-commands feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog } from "../../framework/i18n";

export const en = defineCatalog({});

declare module "../../framework/i18n" {
	interface Catalog {
		customCommands: typeof en;
	}
}
