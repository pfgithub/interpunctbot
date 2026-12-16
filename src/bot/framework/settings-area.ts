// A settings area: one part of /settings (the settings feature's hub), given by the feature
// it belongs to (Feature.settingsArea). The hub lists the areas with where each stands and
// opens their pages; help's Open buttons open them too, and the website says where in
// /settings a page's area is. Each area's page starts with the same header (areaHeader).

import type { GuildCtx } from "./context";
import { button } from "./message";
import { concatText, raw, type Text } from "./markup";
import {
	localize,
	type Catalog,
	type Legacy,
	type LocalizedPlain,
	type PlainLike,
} from "./i18n";
import { row, textBlock, type InnerBlock } from "./layout";
import type { Requires } from "./requires";
import type { Response } from "./response";

export type SettingsArea = {
	/** the area's name in docs pages (DocsPage.panel) and help's catalog */
	id: string;
	/** the area in custom_ids (stored on posted messages: never change one) */
	tag: string;
	/** an emoji */
	icon: string;
	name: LocalizedPlain;
	/** what it's for, when the summary doesn't say */
	about: LocalizedPlain;
	/** where the hub lists it: lower first */
	order: number;
	/** its page, in place of the pressed message */
	open(ctx: GuildCtx): Promise<Response>;
	/** where it stands on this server ("On, in #tickets") */
	summary?(ctx: GuildCtx): Promise<PlainLike>;
	/** who may open it, besides Manage Server */
	requires?: Requires;
};

/**
 * The "‹ All settings" row at the top of an area's page: `back` opens the hub. The one
 * cast: button's spec doesn't narrow to `on` for an unknown M.
 */
export function settingsBackRow<M>(t: Catalog, back: M): InnerBlock<M> {
	return row<M>(
		button<M>({ label: t.framework.allSettings, on: back } as Parameters<
			typeof button<M>
		>[0]),
	);
}

/** An area's heading on its page: its icon and name, then `about` in small text. */
export function areaHeading(
	t: Catalog,
	area: SettingsArea,
	about?: Text | Legacy,
): InnerBlock<never> {
	const heading = `## ${area.icon} ${localize(area.name, t)}`;
	/* eslint-disable local/no-unlocalized-text -- markdown around the area's icon and its name
	   from the catalog; a Legacy `about` is markdown, as it was */
	return textBlock(
		about === undefined
			? raw(heading)
			: concatText(
					raw(`${heading}\n-# `),
					typeof about === "string" ? raw(about) : about,
				),
	);
	/* eslint-enable local/no-unlocalized-text */
}

/** The top of an area's page: "‹ All settings" (`back`), then its heading. */
export function areaHeader<M>(
	t: Catalog,
	area: SettingsArea,
	back: M,
	about?: Text | Legacy,
): InnerBlock<M>[] {
	return [settingsBackRow(t, back), areaHeading(t, area, about)];
}

/** The features' settings areas, in the hub's order. */
export function settingsAreasOf(
	features: readonly { settingsArea?: SettingsArea }[],
): SettingsArea[] {
	return features
		.flatMap((f) => (f.settingsArea ? [f.settingsArea] : []))
		.sort((a, b) => a.order - b.order);
}
