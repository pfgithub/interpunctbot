// Errors a command shows the user, and the replies for errors it didn't expect.
//
// `fail(text)` (or `throw new UserError(text)`) is a normal outcome: the user sees the text,
// the usage result is "ok". Anything else thrown is reported (reportError, with a code the
// user can quote) and answered with the internal-error text of the surface.

import { Text, toText } from "./message";

export class UserError extends Error {
	readonly text: Text;
	constructor(text: string | Text) {
		const t = toText(text);
		super(t.markdown);
		this.text = t;
	}
}

/**
 * How errors look on interactions. "router": the old router's `<:error:…> text`; "fancy":
 * libfancy's `× Error: text`. Ported commands keep the one their users know.
 */
export type ErrorStyle = "router" | "fancy";

/** The old router's marker emoji: [custom emoji, fallback without Use External Emojis]. */
export const MARKERS = {
	success: ["<:success:508840840416854026>", "✅"],
	warning: ["<:warning:508842207089000468>", "⚠"],
	error: ["<:error:508841130503438356>", "❌"],
} as const;

export function interactionErrorText(style: ErrorStyle, text: Text): Text {
	return new Text(
		(style === "fancy" ? "× Error: " : MARKERS.error[0] + " ") +
			text.markdown,
		text.pings,
	);
}

/** A random code shown to the user and stored with the report, so one finds the other. */
export function newErrorCode(): string {
	return Math.floor(Math.random() * 1e15).toString(36);
}

// The old router's texts (messages.ts failure.*) for an error in a text command.
const support = (code: string) =>
	`For help, ask on the support server with your error code \`${code}\`
> **Support Server**: <https://interpunct.info/support>
> **Error Code**: \`${code}\``;

export function textInternalErrorText(code: string): string {
	return (
		"An internal error occured while running this command.\n" +
		support(code)
	);
}

/** After an error from Discord: most likely a permission the bot doesn't have. */
export function textMissingPermissionsText(
	botId: string | undefined,
	code: string,
): string {
	return (
		`<@${botId ?? ""}> does not have some of the permissions it needs to run this command.\n` +
		support(code)
	);
}

export const INTERACTION_INTERNAL_ERROR =
	"Uh oh! Something went wrong while handling this interaction";
