// The minesweeper board's text: which squares are uncovered, and how group joins the
// spoilers of neighbouring empty squares.

import { describe, expect, it } from "vitest";
import {
	createMinesweeperBoard,
	SQUARE_GAP,
} from "../../../../../src/bot/features/fun/minesweeper-board";

/** A random source that answers `values` in turn. */
const sequence = (values: number[]) => {
	let i = 0;
	return () => values[i++ % values.length]!;
};

describe("minesweeper board", () => {
	// one row: two corner squares, a mine, a 1, then two empty squares the corner doesn't reach
	const board = (group: boolean) =>
		createMinesweeperBoard(
			{
				width: 6,
				height: 1,
				mineShare: 0.5,
				theme: "numbers",
				flag: false,
				group,
			},
			sequence([0.9, 0.9, 0.1, 0.9, 0.9, 0.9]),
		);

	it("covers every square the corner doesn't reach in its own spoiler", () => {
		const b = board(false);
		expect(b.mines).toBe(1);
		expect(b.text).toMatchInlineSnapshot(
			`" \` \` ​ \`1\` ​|| \`X\` ||​|| \`1\` ||​|| \` \` ||​|| \` \` ||"`,
		);
	});

	it("with group, neighbouring empty squares share one spoiler", () => {
		expect(board(true).text).toMatchInlineSnapshot(
			`" \` \` ​ \`1\` ​|| \`X\` ||​|| \`1\` ||​|| \` \` ​ \` \` ||"`,
		);
	});

	// Discord reads `||||` as an empty spoiler and the rest of the board's spoilers go
	// out of step, so neighbouring spoilers always have a zero-width space between them.
	it("never puts two spoilers' bars next to each other", () => {
		for (const group of [false, true]) {
			const text = board(group).text;
			expect(text).not.toContain("||||");
			expect(text).toContain(`||${SQUARE_GAP}||`);
		}
	});
});
