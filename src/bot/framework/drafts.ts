// A settings panel's draft: the item being added or changed on its own page (an autodelete
// rule, a rank), with a time menu that ends in "Custom…" to type any time in a form.

import { SECOND } from "../../lib/time-units";
import { durationFromText } from "./duration";
import { warning } from "./response";
import type { Catalog, PlainLike } from "./i18n";
import { plainOf } from "./i18n";

/** The panel with the draft changed. */
export const withDraft = <S extends { draft?: D }, D>(
	state: S,
	d: D,
	next: Partial<D>,
) => ({ state: { ...state, draft: { ...d, ...next } } });

/** The answer when the item a press was for is gone (deleted in another panel). */
export const deletedAlready = (t: Catalog, what: PlainLike) =>
	warning(t.framework.drafts.deletedAlready(plainOf(what)));

/** The time menu's value that opens the form. */
export const CUSTOM_TIME = "custom";

/** The menu's times: `times`, and the draft's own time in order if it isn't one of them. */
export const timesWith = (
	times: readonly number[],
	current: number | undefined,
): readonly number[] =>
	current === undefined || times.includes(current)
		? times
		: [...times, current].sort((a, b) => a - b);

/** The menu's last option, which opens the form; `example` is a time as typed. */
export const customTimeOption = (t: Catalog, example: PlainLike) => ({
	label: t.framework.drafts.customTime,
	description: t.framework.drafts.customTimeHint(plainOf(example)),
	value: CUSTOM_TIME,
});

/** A time typed in the form: undefined unless it is a whole time of at least a second. */
export function customTime(text: string): number | undefined {
	const r = durationFromText(text);
	return "error" in r || r.rest || r.ms < SECOND ? undefined : r.ms;
}

/** A time picked from the menu: its milliseconds, or undefined for anything else. */
export function pickedTime(value: string | undefined): number | undefined {
	const ms = Number(value);
	return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}
