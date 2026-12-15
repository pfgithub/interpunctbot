// The UX samples' shared pieces (plans/ux-style.md): how a reply names a command for the
// surface it answers, code style for user text, and permission denials that name the
// permission and say what to do. These now come from the framework (naming.ts, requires.ts).

import {
	denial,
	type Ctx,
	type Requires,
	type Text,
} from "../../../src/bot/framework";

export {
	beforeCommand,
	code,
	commandRef,
} from "../../../src/bot/framework/naming";

/** Why `ctx`'s user can't do `what` ("change the prefix"), or undefined if they can. */
export function denied(
	ctx: Ctx,
	req: Requires,
	what: string,
): Promise<Text | undefined> {
	return denial(ctx, req, what);
}
