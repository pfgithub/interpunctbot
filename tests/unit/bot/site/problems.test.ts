import { describe, expect, it } from "vitest";
import { problemsLaidOut } from "../../../../src/bot/site/problems";

describe("problemsLaidOut", () => {
	it("puts each common problem above its fix, a quoted message as the bot's", () => {
		const html =
			'<h2 id="common-problems">Common problems</h2><ul>' +
			"<li><code>/purge</code> does nothing: give it Manage Messages.</li>" +
			"<li>&quot;That time is negative&quot; → Use a positive time, like 10m.</li>" +
			"<li>A line with no fix</li>" +
			'</ul><h2 id="more">More</h2><ul><li>Not a problem: kept</li></ul>';
		expect(problemsLaidOut(html)).toBe(
			'<h2 id="common-problems">Common problems</h2><ul>' +
				'<li><span class="ip-problem"><code>/purge</code> does nothing</span> <span class="ip-fix">Give it Manage Messages.</span></li>' +
				'<li><span class="ip-problem"><q class="ip-said">That time is negative</q></span> <span class="ip-fix">Use a positive time, like 10m.</span></li>' +
				"<li>A line with no fix</li>" +
				'</ul><h2 id="more">More</h2><ul><li>Not a problem: kept</li></ul>',
		);
	});

	it("doesn't split at a colon inside an element", () => {
		const html =
			'<h2 id="common-problems">Common problems</h2><ul>' +
			"<li><code>a: b</code> fails: fix it</li></ul>";
		expect(problemsLaidOut(html)).toContain(
			'<span class="ip-problem"><code>a: b</code> fails</span>',
		);
	});
});
