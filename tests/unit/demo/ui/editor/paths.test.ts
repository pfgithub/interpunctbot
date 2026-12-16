// The editor's paths into its JSON (demo/ui/editor/paths.ts): reading a value, a record or a
// list at a path, and nothing where the path leaves the JSON; writing at a path; the parts a
// path goes through.

import { describe, expect, it } from "vitest";
import {
	ancestors,
	arrayAt,
	isRecord,
	join,
	keys,
	nodePath,
	parentOf,
	placeOf,
	put,
	recordAt,
	valueAt,
} from "../../../../../demo/ui/editor/paths";

const doc = {
	title: "Form",
	components: [{ type: 18, label: "Question", component: { type: 4 } }],
};

describe("editor paths", () => {
	it("splits a path into keys, numbers for list indexes", () => {
		expect(keys("components/0/label")).toEqual(["components", 0, "label"]);
		expect(keys("")).toEqual([]);
	});

	it("reads the value at a path, or undefined where it leaves the JSON", () => {
		expect(valueAt("components/0/label", doc)).toBe("Question");
		expect(valueAt("components/0/component", doc)).toEqual({ type: 4 });
		expect(valueAt("components/3/label", doc)).toBeUndefined();
		expect(valueAt("title/length", doc)).toBeUndefined();
		// only own keys: not an object's prototype
		expect(valueAt("toString", doc)).toBeUndefined();
	});

	it("reads a record or a list at a path only when that's what is there", () => {
		expect(recordAt("components/0", doc)).toEqual(doc.components[0]);
		expect(recordAt("components", doc)).toBeUndefined();
		expect(recordAt("title", doc)).toBeUndefined();
		expect(arrayAt("components", doc)).toBe(doc.components);
		expect(arrayAt("components/0", doc)).toBeUndefined();
		expect(isRecord({})).toBe(true);
		expect(isRecord([])).toBe(false);
		expect(isRecord(null)).toBe(false);
	});

	it("writes at a path, making objects on the way, and deletes for undefined", () => {
		const o: Record<string, unknown> = { components: [{ type: 2 }] };
		put(o, "components/0/label", "Go");
		put(o, "embeds/0/title", "T");
		expect(o).toEqual({
			components: [{ type: 2, label: "Go" }],
			embeds: { 0: { title: "T" } },
		});
		put(o, "components/0/label", undefined);
		expect(o.components).toEqual([{ type: 2 }]);
		put(o, "", 1);
		expect(Object.keys(o)).toEqual(["components", "embeds"]);
	});

	it("names a part's list and place, and the parts above it", () => {
		expect(placeOf("components/0/components/2")).toEqual({
			list: "components/0/components",
			index: 2,
		});
		expect(placeOf("components/0/label")).toBeUndefined();
		expect(join("", "components", 0)).toBe("components/0");
		expect(ancestors("components/1/component")).toEqual([
			"",
			"components/1",
			"components/1/component",
		]);
		expect(ancestors("title")).toEqual(["", "title"]);
		expect(parentOf("components/1/component")).toBe("components/1");
		expect(parentOf("components/1")).toBe("");
		expect(parentOf("")).toBeNull();
		expect(nodePath("content")).toBe("");
		expect(nodePath("components/1")).toBe("components/1");
	});
});
