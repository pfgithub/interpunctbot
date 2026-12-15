// What the demo server (server.ts) and the browser UI (ui/) send each other over the
// WebSocket: the server sends the whole state whenever something changed, the UI sends
// actions. A user's action is a flow step (flow.ts), so it can be mirrored to both sides of
// a before/after comparison and recorded as a flow.

import type { Step, World } from "./flow/format.ts";
import type { SlashCommandDef } from "./flow/slash.ts";
import type { Component, Names, ViewMessage } from "./flow/view.ts";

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
	/**
	 * by user name: what a `draft` step typed in the chat box (`chat`, in channel `in`) and
	 * filled in the open form (`form`), not sent yet
	 */
	drafts: Record<
		string,
		{ chat?: Step; in?: string; form?: Record<string, unknown> }
	>;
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

export type DemoState = {
	sides: SideState[];
	/** world users, in order */
	users: string[];
	flows: FlowInfo[];
	flow: {
		file?: string;
		name: string;
		description?: string;
		/**
		 * the flow's rows; a user story's pair (kind "pair") has each side's steps, the
		 * left side's in `before`
		 */
		steps: {
			text: string;
			note?: string;
			kind: string;
			/** the step itself (the UI animates it) */
			step?: Step;
			pair?: {
				before: {
					text: string;
					note?: string;
					kind: string;
					step: Step;
				}[];
				after: {
					text: string;
					note?: string;
					kind: string;
					step: Step;
				}[];
			};
		}[];
		/**
		 * the moves: one side's step each, a row's left side (before) first; `ran` of them
		 * have run, `next` is the one to run next (none at the end), the `index`th of its
		 * side's steps in row `beat`
		 */
		moves: number;
		ran: number;
		next?: { beat: number; side: number; index: number };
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
	| { type: "seek"; to: number };

export type ServerMessage =
	| { type: "state"; state: DemoState }
	| {
			type: "autocomplete";
			id: number;
			choices: { name: string; value: string | number }[];
			error?: string;
	  };
