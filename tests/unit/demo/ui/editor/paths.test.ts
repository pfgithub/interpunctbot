// The editor's paths into its JSON (demo/ui/editor/paths.ts): reading a value, a record or a
// list at a path, and nothing where the path leaves the JSON.

import { describe, expect, it } from "vitest";
import {
	arrayAt,
	isRecord,
	keys,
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
});
