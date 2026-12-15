// Help for the debug and owner commands: hidden, so it shows in Discord only.

import type { CommandDocs } from "../../framework";

export function hiddenDocs(
	path: string,
	usage: string,
	description: string,
): CommandDocs {
	return { path, usage, description, examples: [], hidden: true };
}
