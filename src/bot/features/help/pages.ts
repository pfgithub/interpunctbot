// Docs pages that aren't a command's: the guides, the site's front page,
// the privacy policy and terms, the update notes, and the permission and help error pages.
// In docs markup (DG).

import {
	docsPage,
	errorPage,
	type Catalog,
	type DocsPage,
	type Plain,
} from "../../framework";

/** A guide page's text: its title, summary and body. */
type GuideText = { title: Plain; summary: Plain; body: Plain };

/** A guide page: its path, and its text from the catalog. */
export const guidePage = (
	path: string,
	text: (t: Catalog) => GuideText,
): DocsPage =>
	docsPage({
		path,
		title: (t) => text(t).title,
		summary: (t) => text(t).summary,
		short: (t) => text(t).body,
	});

export const helpPages: DocsPage[] = [
	guidePage("/help/start", (t) => t.help.pages.helpStart),
	guidePage("/index", (t) => t.help.pages.index),
	guidePage("/privacy", (t) => t.help.pages.privacy),
	guidePage("/tos", (t) => t.help.pages.tos),
	guidePage("/updates", (t) => t.help.pages.updates),
	guidePage("/updates/2021-05-30", (t) => t.help.pages.updates20210530),
	guidePage("/updates/2020-03-12", (t) => t.help.pages.updates20200312),
	guidePage("/updates/2020-07-30", (t) => t.help.pages.updates20200730),
	guidePage("/updates/ipv3", (t) => t.help.pages.updatesIpv3),
	guidePage("/404", (t) => t.help.pages.page404),
	guidePage("/errors/perm", (t) => t.help.pages.errorsPerm),
	errorPage("/errors/perm/manage-roles", {
		overview: (t) => t.help.pages.errorsPermManageRoles.overview,
		detail: (t) => t.help.pages.errorsPermManageRoles.detail,
		mainPath: "/errors/perm",
	}),
	errorPage("/errors/theirperms/manage-roles/not-high-enough", {
		overview: (t) =>
			t.help.pages.errorsTheirpermsManageRolesNotHighEnough.overview,
		detail: (t) =>
			t.help.pages.errorsTheirpermsManageRolesNotHighEnough.detail,
		mainPath: "/errors/perm",
	}),
	errorPage("/errors/ourperms/manage-roles", {
		overview: (t) => t.help.pages.errorsOurpermsManageRoles.overview,
		detail: (t) => t.help.pages.errorsOurpermsManageRoles.detail,
		mainPath: "/errors/perm",
	}),
	errorPage("/errors/ourperms/manage-roles/not-high-enough", {
		overview: (t) =>
			t.help.pages.errorsOurpermsManageRolesNotHighEnough.overview,
		detail: (t) =>
			t.help.pages.errorsOurpermsManageRolesNotHighEnough.detail,
		mainPath: "/errors/perm",
	}),
	guidePage("/help/administration", (t) => t.help.pages.helpAdministration),
	errorPage("/errors/pms", {
		overview: (t) => t.help.pages.errorsPms.overview,
		detail: (t) => t.help.pages.errorsPms.detail,
		mainPath: "/help",
	}),
	errorPage("/errors/help-path-not-found", {
		overview: (t) => t.help.pages.errorsHelpPathNotFound.overview,
		detail: (t) => t.help.pages.errorsHelpPathNotFound.detail,
		mainPath: "/help/help/help",
	}),

	guidePage("/about", (t) => t.help.pages.about),
];
