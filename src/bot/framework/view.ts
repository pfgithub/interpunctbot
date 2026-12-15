// What a reply, an update or a sent message shows: a legacy message (Msg: content,
// embeds, action rows) or a components v2 layout (Layout). Both carry the same Text,
// buttons and selects; this file sends either.

import { mergePings, Text } from "./markup";
import {
	prefixLayout,
	resolveLayoutActions,
	wireLayout,
	type Layout,
	type WireLayout,
	type WireLayoutEdit,
} from "./layout";
import {
	resolveActions,
	wireFiles,
	wireMessage,
	type LegacyMessage,
	type WireFile,
	type WireMessage,
} from "./message";

export type View<M = never> = LegacyMessage<M> | Layout<M>;

export function isLayout<M>(v: View<M>): v is Layout<M> {
	return v.layout !== undefined;
}

/**
 * The view as Discord's JSON. `edit`: for editing an existing message, so a layout also
 * clears a legacy message's content and embeds (a legacy message becomes a layout; the
 * other way round is refused by Discord, and by the framework where it knows the message).
 */
export function wireView(v: View): WireMessage | WireLayout;
export function wireView(
	v: View,
	opts: { edit?: boolean },
): WireMessage | WireLayout | WireLayoutEdit;
export function wireView(
	v: View,
	opts: { edit?: boolean } = {},
): WireMessage | WireLayout | WireLayoutEdit {
	return isLayout(v) ? wireLayout(v, { upgrade: opts.edit }) : wireMessage(v);
}

export function wireViewFiles(v: View): WireFile[] {
	return wireFiles(v);
}

export function resolveViewActions<M>(
	v: View<M>,
	encode: (on: M) => string,
): View {
	return isLayout(v)
		? resolveLayoutActions(v, encode)
		: resolveActions(v, encode);
}

/** The view with `prefix` before its text (reply tones, text command replies). */
export function prefixView(v: View, prefix: Text): View {
	if (isLayout(v)) return prefixLayout(v, prefix);
	const text = v.text ?? new Text("");
	return {
		...v,
		text: new Text(
			prefix.markdown + text.markdown,
			mergePings(prefix.pings, text.pings),
		),
	};
}
