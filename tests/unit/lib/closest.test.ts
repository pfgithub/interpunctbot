import { describe, expect, it } from "vitest";
import { closestName, editDistance } from "../../../src/lib/closest";

describe("editDistance", () => {
	it("counts insertions, deletions, substitutions and swaps", () => {
		expect(editDistance("purge", "purge")).toBe(0);
		expect(editDistance("purg", "purge")).toBe(1);
		expect(editDistance("puurge", "purge")).toBe(1);
		expect(editDistance("pirge", "purge")).toBe(1);
		expect(editDistance("pugre", "purge")).toBe(1);
		expect(editDistance("", "abc")).toBe(3);
	});
});

describe("closestName", () => {
	const names = ["purge", "ping", "pong", "help", "remindme"];
	it("the closest name when it's close enough", () => {
		expect(closestName("purg", names)).toBe("purge");
		expect(closestName("HLEP", names)).toBe("help");
		expect(closestName("remindem", names)).toBe("remindme");
		expect(closestName("pinh", names)).toBe("ping");
	});
	it("nothing when no name is close", () => {
		expect(closestName("xyzzy", names)).toBeUndefined();
		expect(closestName("hello", names)).toBeUndefined();
	});
	it("the first of equally close names", () => {
		expect(closestName("pung", names)).toBe("ping");
	});
});
