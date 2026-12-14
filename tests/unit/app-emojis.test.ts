import { describe, expect, it } from "vitest";
import type { REST } from "@discordjs/rest";
import { emoji, hasEmoji, loadAppEmojis } from "../../src/bot/app-emojis";

type Call = { method: string; route: string; body?: { name?: string } };

/** An application with two emojis: success, and one the repo no longer has. */
function fakeRest(): { rest: REST; calls: Call[] } {
	const calls: Call[] = [];
	let items = [
		{ id: "1300000000000000001", name: "success", animated: false },
		{ id: "1300000000000000002", name: "gone", animated: false },
	];
	let next = 10;
	const rest = {
		get: async (route: string) => {
			calls.push({ method: "GET", route });
			if (route === "/applications/@me") return { id: "app" };
			return { items };
		},
		post: async (route: string, o: { body: { name: string } }) => {
			calls.push({ method: "POST", route, body: o.body });
			const e = {
				id: String(1300000000000000000n + BigInt(next++)),
				name: o.body.name,
				animated: false,
			};
			items = [...items, e];
			return e;
		},
		delete: async (route: string) => {
			calls.push({ method: "DELETE", route });
			items = items.filter((e) => !route.endsWith("/" + e.id));
		},
	};
	return { rest: rest as unknown as REST, calls };
}

describe("application emojis", () => {
	it("names the repo's pictures, and syncs the application with them", async () => {
		expect(hasEmoji("success")).toBe(true);
		expect(hasEmoji("gone")).toBe(false);
		expect(() => emoji("gone")).toThrow();
		// not loaded yet: id 0
		expect(emoji("success")).toBe("<:success:0>");
		expect(emoji("loading")).toBe("<a:loading:0>");

		const { rest, calls } = fakeRest();
		await loadAppEmojis(rest, true);
		expect(calls).toContainEqual({
			method: "DELETE",
			route: "/applications/app/emojis/1300000000000000002",
		});
		const uploaded = calls.filter((c) => c.method === "POST");
		// every picture but success, which the application has
		expect(uploaded.map((c) => c.body?.name)).not.toContain("success");
		expect(uploaded.map((c) => c.body?.name)).toContain("loading");
		expect(emoji("success")).toBe("<:success:1300000000000000001>");
		expect(emoji("loading")).toMatch(/^<a:loading:13\d{17}>$/);
	});
});
