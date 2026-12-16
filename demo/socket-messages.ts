// What the demo server (server.ts) and the browser UI (ui/) send each other over the
// WebSocket: the server sends the whole state whenever something changed, the UI sends
// actions. A user's action is a flow step (format.ts), so it can be mirrored to both sides of
// a before/after comparison and recorded as a flow.

import type { Step, StepKind, World } from "../sim/flow/format.ts";
import type { UserDrafts } from "../sim/flow/runner.ts";
import type { SlashCommandDef } from "../sim/flow/slash.ts";
import type { Component, Names, ViewMessage } from "../sim/flow/view.ts";

export type LogEntry = {
	at: number;
	kind: "rest" | "gateway" | "bot" | "step" | "error";
	text: string;
};

type ModalData = {
	custom_id: string;
	title: string;
	components: Component[];
};

export type StepOutcome = {
	ok: boolean;
	error?: string;
	timedOut?: boolean;
	ms: number;
	/** REST calls the bot made during the step */
	calls: number;
};

export type SideState = {
	label: string;
	/** "<ref> (<commit>)", or "working tree" */
	ref: string;
	status: "starting" | "ready" | "error";
	error?: string;
	guild?: { id: string; name: string };
	channels: {
		id: string;
		name: string;
		type: number;
		parentId?: string;
		/** the name with users' ids as templates ("ticket-{member.id}"): the same on both sides */
		key: string;
		/** world users who can see it */
		viewers: string[];
	}[];
	members: {
		id: string;
		name: string;
		roles: string[];
		owner: boolean;
		/** left the server (a `leave` step) */
		left?: boolean;
	}[];
	roles: { id: string; name: string }[];
	emojis: { id: string; name: string }[];
	messages: ViewMessage[];
	names: Names;
	/** open modals, by user name */
	modals: Record<string, ModalData>;
	/** by user name: what a `draft` step typed in the chat box and filled in the open form */
	drafts: Record<string, UserDrafts>;
	/** why this side's story path gave up, once it has */
	gaveUp?: string;
	log: LogEntry[];
	/** per step of the flow */
	results: (StepOutcome | null)[];
	busy: boolean;
	/** the user and channel a flow step without `as` or `in` uses */
	current?: { as: string; in: string };
	/** application commands this side's bot registered (slash: type 1, message: type 3) */
	commands: SlashCommandDef[];
};

export type FlowInfo = { file: string; name: string; description?: string };

/** A step as the step list shows it. */
export type StepView = {
	text: string;
	note?: string;
	kind: StepKind;
	/** the step itself (the page animates it) */
	step: Step;
};

/** A row of the step list: a shared step (both sides play it) or a story's pair. */
type RowView = {
	shared: boolean;
	/** a pair's note, above it */
	note?: string;
	/** the steps the left side (with two sides) plays in this row */
	before: StepView[];
	/** the steps the right side (or a single side) plays in this row */
	after: StepView[];
};

/** One side's step of the flow: the `index`th of its steps in row `row`. */
export type Move = { row: number; side: number; index: number };

export type DemoState = {
	sides: SideState[];
	/** world users, in order */
	users: string[];
	flows: FlowInfo[];
	flow: {
		file?: string;
		name: string;
		description?: string;
		rows: RowView[];
		/**
		 * the moves: one side's step each, a row's left side (before) first; `ran` of them
		 * have run, `next` is the one to run next (none at the end)
		 */
		moves: number;
		ran: number;
		next?: Move;
		/** a move is running */
		running: boolean;
		/** seeking (moves run without animations until `ran` is this) */
		seeking?: number;
	};
	latency: { restMs: number; gatewayMs: number };
	/** what was done in the UI since the world was built, as flow steps */
	recorded: Step[];
	world: World;
};

/** One of the bot's user-facing strings, for the string review (demo/strings.ts). */
export type StringView = {
	id: string;
	/** with `{}` where the code puts a value */
	text: string;
	status: "approved" | "waiting";
	/** the approved text this one most likely replaces */
	was?: string;
	/** the text the running bot still shows: the string was edited since it was built */
	shownAs?: string;
	places: { file: string; line: number; where: string }[];
};

/** The string review's state (`npm run strings:review`). */
export type StringsState = {
	strings: StringView[];
	waiting: number;
	/** strings edited since the bot was built */
	edited: number;
	/** the bot being rebuilt and the flow played again after an edit */
	build: "built" | "building" | "failed";
	/** why the last rebuild or save failed */
	error?: string;
};

export type ClientMessage =
	/** a user's action; on one side only, or (default) every side */
	| { type: "step"; step: Step; side?: number }
	/** load a flow (a new world on every side) */
	| { type: "flow"; file: string }
	/** the current flow from the start, in a new world */
	| { type: "reset" }
	/** the next move (the UI has played its animation) */
	| { type: "next" }
	| { type: "latency"; restMs: number; gatewayMs: number }
	| {
			type: "autocomplete";
			id: number;
			/** the side whose bot answers */
			side: number;
			as: string;
			in: string;
			command: string;
			path: string[];
			options: Record<string, string>;
			focused: string;
	  }
	/** the user closed a modal without submitting */
	| { type: "dismiss"; as: string }
	/**
	 * go to move `to` of the flow without the animations: the moves before it run (from a
	 * new world when it's behind, or when steps were done by hand)
	 */
	| { type: "seek"; to: number }
	/** string review: put `text` in the code in place of string `id`, and approve it or not */
	| { type: "strings-save"; id: string; text: string; approve: boolean }
	| { type: "strings-approve"; ids: string[] };

export type ServerMessage =
	| { type: "state"; state: DemoState }
	| { type: "strings"; strings: StringsState }
	| {
			type: "autocomplete";
			id: number;
			choices: { name: string; value: string | number }[];
			error?: string;
	  };
