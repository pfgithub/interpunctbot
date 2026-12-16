// The /arg pages: how to give each kind of value to a command, and the error pages that
// argument errors link to, in docs markup (DG).

import { errorPage, type DocsPage } from "../../framework";
import { guidePage } from "./pages";

export const argPages: DocsPage[] = [
	guidePage("/arg", (t) => t.help.argPages.arg),

	guidePage("/arg/channel", (t) => t.help.argPages.argChannel),
	errorPage("/arg/channel/not-found", {
		overview: (t) => t.help.argPages.argChannelNotFound.overview,
		detail: (t) => t.help.argPages.argChannelNotFound.detail,
		mainPath: "/arg/channel",
	}),
	errorPage("/arg/channel/thread-not-allowed", {
		overview: (t) => t.help.argPages.argChannelThreadNotAllowed.overview,
		detail: (t) => t.help.argPages.argChannelThreadNotAllowed.detail,
		mainPath: "/arg/channel",
	}),

	guidePage("/arg/role", (t) => t.help.argPages.argRole),
	errorPage("/arg/role/not-found", {
		overview: (t) => t.help.argPages.argRoleNotFound.overview,
		detail: (t) => t.help.argPages.argRoleNotFound.detail,
		mainPath: "/arg/role",
	}),
	errorPage("/arg/role/multiple-found", {
		overview: (t) => t.help.argPages.argRoleMultipleFound.overview,
		detail: (t) => t.help.argPages.argRoleMultipleFound.detail,
		mainPath: "/arg/role",
	}),

	guidePage("/arg/user", (t) => t.help.argPages.argUser),
	errorPage("/arg/user/not-found", {
		overview: (t) => t.help.argPages.argUserNotFound.overview,
		detail: (t) => t.help.argPages.argUserNotFound.detail,
		mainPath: "/arg/user",
	}),

	guidePage("/arg/emoji", (t) => t.help.argPages.argEmoji),
	errorPage("/arg/emoji/not-found", {
		overview: (t) => t.help.argPages.argEmojiNotFound.overview,
		detail: (t) => t.help.argPages.argEmojiNotFound.detail,
		mainPath: "/arg/emoji",
	}),

	guidePage("/arg/message", (t) => t.help.argPages.argMessage),
	errorPage("/arg/message/not-found", {
		overview: (t) => t.help.argPages.argMessageNotFound.overview,
		detail: (t) => t.help.argPages.argMessageNotFound.detail,
		mainPath: "/arg/message",
	}),
	errorPage("/arg/message/different-server", {
		overview: (t) => t.help.argPages.argMessageDifferentServer.overview,
		detail: (t) => t.help.argPages.argMessageDifferentServer.detail,
		mainPath: "/arg/message",
	}),

	guidePage("/arg/duration", (t) => t.help.argPages.argDuration),
	guidePage("/arg/duration/units", (t) => t.help.argPages.argDurationUnits),
	errorPage("/arg/duration/not-found", {
		overview: (t) => t.help.argPages.argDurationNotFound.overview,
		detail: (t) => t.help.argPages.argDurationNotFound.detail,
		mainPath: "/arg/duration",
	}),
	errorPage("/arg/duration/bad-unit", {
		overview: (t) => t.help.argPages.argDurationBadUnit.overview,
		detail: (t) => t.help.argPages.argDurationBadUnit.detail,
		mainPath: "/arg/duration",
	}),
	errorPage("/arg/duration/in-the-past", {
		overview: (t) => t.help.argPages.argDurationInThePast.overview,
		detail: (t) => t.help.argPages.argDurationInThePast.detail,
		mainPath: "/arg/duration",
	}),

	guidePage("/arg/number", (t) => t.help.argPages.argNumber),
	errorPage("/arg/number/not-found", {
		overview: (t) => t.help.argPages.argNumberNotFound.overview,
		detail: (t) => t.help.argPages.argNumberNotFound.detail,
		mainPath: "/arg/number",
	}),

	guidePage("/arg/enum", (t) => t.help.argPages.argEnum),
	errorPage("/arg/enum/not-found", {
		overview: (t) => t.help.argPages.argEnumNotFound.overview,
		detail: (t) => t.help.argPages.argEnumNotFound.detail,
		mainPath: "/arg/enum",
	}),

	guidePage("/arg/word", (t) => t.help.argPages.argWord),
	errorPage("/arg/word/not-found", {
		overview: (t) => t.help.argPages.argWordNotFound.overview,
		detail: (t) => t.help.argPages.argWordNotFound.detail,
		mainPath: "/arg/word",
	}),
];
