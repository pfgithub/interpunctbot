// A settings area's page opened from outside /settings: the Open button (help's topic pages,
// a moved command's notice) and the route it presses, which checks the area's requirements
// as /settings does and answers with the page as a new private message.

import type { Ctx, GuildCtx } from "./context";
import { button, type Button } from "./message";
import { localize, type Catalog } from "./i18n";
import { checkRequires, manageServer } from "./requires";
import { reply, type Response } from "./response";
import { route } from "./routes";
import { inactive } from "./elements/press";
import type { SettingsArea } from "./settings-area";
import { globalConfig } from "../../config";

/** Why the member can't open the area (besides Manage Server), as a private answer; undefined if they can. */
export async function areaDenial(
	area: SettingsArea,
	ctx: GuildCtx,
): Promise<Response | undefined> {
	if (!area.requires) return undefined;
	const denied = await checkRequires(area.requires, ctx, {
		ownerIds: globalConfig.owners,
		action: ctx.t.framework.areas.openAction(localize(area.name, ctx.t)),
	});
	return denied
		? reply(denied, { visibility: "private", tone: "warning" })
		: undefined;
}

/**
 * An area's page as its own private message, from a button on another message (help's
 * Open, a moved command's notice): the area's checks first, as from /settings. The
 * settings feature lists it in its routes.
 */
export const openAreaButton = route({
	prefix: "SETTINGS_AREA",
	requires: manageServer,
	parse: ([tag]) => (tag === undefined ? undefined : { tag }),
	async handle(ctx, { tag }): Promise<Response> {
		const area = ctx.features.settingsAreas.find((a) => a.tag === tag);
		// a tag no area has: as a button that's no longer active
		if (!area) return inactive(ctx.t);
		const denied = await areaDenial(area, ctx);
		if (denied) return denied;
		const page = await area.open(ctx);
		// a page opens in place of the pressed message; here it's a new one
		return page.kind === "update"
			? reply(page.message, { visibility: "private" })
			: page;
	},
});

/** The button that opens an area's page as a new private message: "Open Tickets". */
export function areaButton(area: SettingsArea, t: Catalog): Button<never> {
	return button({
		label: t.framework.areas.open(localize(area.name, t)),
		emoji: area.icon,
		style: "secondary",
		customId: openAreaButton.id(area.tag),
	});
}

/**
 * The Open button of the area with this id, for a message outside /settings; none outside
 * a server (an area's page needs one) or for an id no area has.
 */
export function areaButtonFor(
	ctx: Ctx,
	areaId: string | undefined,
): Button<never> | undefined {
	if (areaId === undefined || !ctx.guild) return undefined;
	const area = ctx.features.settingsArea(areaId);
	return area && areaButton(area, ctx.t);
}
