import { describe, expect, it } from "vitest";
import { inline } from "../../../src/lib/discord-markdown";

const ctx = { name: (id: string) => (id === "2" ? "help" : undefined) };

describe("Discord's links in markdown", () => {
	it("a message link shows as its channel and a message icon", () => {
		const html = inline(
			"Reacting to https://discord.com/channels/1/2/3 opens a ticket.",
			ctx,
		);
		expect(html).toMatch(
			/^Reacting to <a class="mention channel-mention message-link" href="https:\/\/discord\.com\/channels\/1\/2\/3"[^>]*>.*help<span class="link-sep">›<\/span><svg class="message-icon".*<\/a> opens a ticket\.$/,
		);
	});

	it("a channel link, in angle brackets or not, shows as the channel", () => {
		for (const text of [
			"<https://discord.com/channels/1/2>",
			"https://ptb.discord.com/channels/1/2",
		]) {
			const html = inline(text, ctx);
			expect(html).toMatch(/^<a class="mention channel-mention" /);
			expect(html).toMatch(/help<\/a>$/);
		}
	});

	it("a masked link keeps its text, and other links stay links", () => {
		expect(
			inline("[the button](https://discord.com/channels/1/2/3)", ctx),
		).toMatch(/^<a href="[^"]+"[^>]*>the button<\/a>$/);
		expect(inline("https://example.com/channels/1/2", ctx)).toMatch(
			/^<a href="https:\/\/example\.com\/channels\/1\/2"/,
		);
	});
});
