// src/bot/site/pages.ts pageProblems: a website page is the docs text, not a drawn Discord
// message, and doesn't link to itself; examples may draw anything.

import { expect, it } from "vitest";
import { pageProblems } from "../../../../src/bot/site/pages";

const example = (inner: string) =>
	`<!-- example --><div class="ip-example"><ol class="ip-frames"><li class="ip-frame"><div class="ip-discord">${inner}</div></li></ol></div><!-- /example -->`;

it("a page of text and examples is fine, whatever the examples draw", () => {
	expect(
		pageProblems({
			path: "/help/purge/",
			body: `<div class="ip-docs">Deletes messages. <a href="/help/channels/">Channels</a></div>${example('<a href="https://interpunct.info/help/purge">help</a>')}`,
		}),
	).toEqual([]);
});

it("a drawn message outside an example, or a link to the page itself, is wrong", () => {
	expect(
		pageProblems({
			path: "/help/autodelete/",
			body: `<div class="ip-discord"><a class="btn" href="https://interpunct.info/help/autodelete#more">More on the website</a></div>${example("")}<a href="/help/autodelete/">again</a>`,
		}),
	).toEqual([
		"/help/autodelete/: a Discord message outside an example",
		"/help/autodelete/: links to itself (https://interpunct.info/help/autodelete#more)",
		"/help/autodelete/: links to itself (/help/autodelete/)",
	]);
});
