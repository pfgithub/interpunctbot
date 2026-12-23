// Errors a command shows the user, and the replies for errors it didn't expect
// (plans/ux-style.md, section 3).
//
// `fail(text)` (or `throw new UserError(text)`) is a normal outcome: the user sees the text,
// the usage result is "ok". Anything else thrown is reported (reportError, with a code the
// user can quote) and answered with the internal-error text, the same on every surface (plans/ux-style.md rule 11).

import { RESTJSONErrorCodes } from "discord-api-types/v10";
import { discordErrorCode } from "../../lib/discord-errors";
import { Text } from "./markup";
import type { Catalog, TextLike } from "./i18n";
import { emoji } from "./app-emojis";
import { concatText, markdownOf } from "./markup";
import { textOf } from "./i18n";
import type { Button } from "./message";

export class UserError extends Error {
	readonly text: Text;
	/**
	 * buttons under the text, that lead on from the error: a command's Help, an Open, a
	 * fresh copy of a stale panel
	 */
	readonly buttons: readonly Button<never>[];
	constructor(text: TextLike, buttons: readonly Button<never>[] = []) {
		const t = textOf(text);
		super(markdownOf(t));
		this.text = t;
		this.buttons = buttons;
	}

	/** the buttons as a legacy message's rows: none, or one row */
	get rows(): Button<never>[][] {
		return this.buttons.length ? [[...this.buttons]] : [];
	}
}

/**
 * Reply markers: [custom emoji, fallback without Use External Emojis]. Read when used, as
 * the emojis' ids are (src/bot/framework/app-emojis.ts).
 */
export const MARKERS = {
	get success() {
		return [emoji("success"), "✅"] as const;
	},
	get warning() {
		return [emoji("warning"), "⚠"] as const;
	},
	get error() {
		return [emoji("error"), "❌"] as const;
	},
};

/** An error on an interaction: the error marker, then the text. */
export function interactionErrorText(text: Text): Text {
	return concatText(new Text(MARKERS.error[0] + " "), text);
}

/** A random code shown to the user and stored with the report, so one finds the other. */
export function createErrorCode(): string {
	return Math.floor(Math.random() * 1e15).toString(36);
}

/** An error the bot didn't expect, on every surface, with the report's code. */
export function internalErrorText(t: Catalog, code: string): Text {
	return t.framework.errors.internal(code);
}

// Discord's codes for a refused call: Missing Access and Missing Permissions
const PERMISSION_CODES: ReadonlySet<number> = new Set([
	RESTJSONErrorCodes.MissingAccess,
	RESTJSONErrorCodes.MissingPermissions,
]);

/** Whether Discord refused a call because the bot lacks access or a permission. */
export function refusedForPermission(e: unknown): boolean {
	const code = discordErrorCode(e);
	return code !== undefined && PERMISSION_CODES.has(code);
}

/** The text for an error that was thrown: a refused permission or anything else. */
export function thrownErrorText(t: Catalog, e: unknown, code: string): Text {
	// after Discord refused a call for a missing permission (the requires check said yes,
	// so a channel's overwrites or the role order are the likely reason)
	return refusedForPermission(e)
		? t.framework.errors.missingPermissions(code)
		: internalErrorText(t, code);
}
