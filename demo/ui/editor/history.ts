// The editor's undo history: each state of the document as its JSON. Typing in one field
// within a second is one step, so undo takes back a word, not a letter.

/** How long typing in one field stays one step. */
const MERGE_MS = 1000;

export type History = {
	/**
	 * Records `state` after a change by `key` (a field; "" for anything else) at `nowMs`.
	 * False when it is the state already recorded.
	 */
	record(state: string, change: { key?: string; nowMs: number }): boolean;
	/** The state `by` steps back (-1) or forward (1), or undefined past either end. */
	travel(by: number): string | undefined;
	/** The next change is a step of its own, whatever field it is in. */
	breakStep(): void;
};

export function createHistory(): History {
	const past: string[] = [];
	let pos = -1;
	let lastKey = "";
	let lastAtMs = 0;
	return {
		record(state, { key = "", nowMs }) {
			if (state === past[pos]) return false;
			const sameStep =
				key !== "" &&
				key === lastKey &&
				nowMs - lastAtMs < MERGE_MS &&
				pos === past.length - 1;
			if (sameStep) past[pos] = state;
			else {
				// a change after an undo drops the steps that were undone
				past.splice(pos + 1);
				past.push(state);
				pos = past.length - 1;
			}
			lastKey = key;
			lastAtMs = nowMs;
			return true;
		},
		travel(by) {
			const to = pos + by;
			if (to < 0 || to >= past.length) return undefined;
			pos = to;
			lastKey = "";
			return past[pos];
		},
		breakStep() {
			lastKey = "";
		},
	};
}
