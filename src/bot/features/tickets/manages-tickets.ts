import type { InServer } from "../../framework";

/**
 * Who may use the ticket panel and turn tickets off: it makes channels, sets their
 * permissions and gives roles access to them, so whoever uses it must be able to do that
 * themselves.
 */
export const MANAGES_TICKETS: InServer = Object.freeze({
	guild: true,
	runner: Object.freeze([
		"manage_server",
		"manage_channels",
		"manage_roles",
	] as const),
});
