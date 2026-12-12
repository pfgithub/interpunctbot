// What the demo server (server.ts) and the browser UI (ui/) send each other over the
// WebSocket: the server sends the whole state whenever something changed, the UI sends
// actions. A user's action is a flow step (flow.ts), so it can be mirrored to both sides of
// a before/after comparison and recorded as a flow.

import type { Step, World } from "./flow/flow.ts";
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
	members: { id: string; name: string; roles: string[]; owner: boolean }[];
	roles: { id: string; name: string }[];
	emojis: { id: string; name: string }[];
	messages: ViewMessage[];
	names: Names;
	/** open modals, by user name */
	modals: Record<string, ModalData>;
	log: LogEntry[];
	/** per step of the flow */
	results: (StepOutcome | null)[];
	busy: boolean;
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
		 * the flow's moves; a user story's split move has each path's step (kind
		 * "split"), the left side's in `before`, and the split's note on its first move
		 */
		steps: {
			text: string;
			note?: string;
			kind: string;
			split?: {
				before?: { text: string; note?: string; kind: string };
				after?: { text: string; note?: string; kind: string };
			};
		}[];
		/** the next step to run */
		position: number;
		/** who acted in the last step run, and where: the UI follows them */
		actor?: { as: string; in: string };
		playing: boolean;
	};
	/** application commands the bot registered (slash: type 1, message: type 3) */
	commands: SlashCommandDef[];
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
	| { type: "next" }
	| { type: "play" }
	| { type: "pause" }
	| { type: "latency"; restMs: number; gatewayMs: number }
	| {
			type: "autocomplete";
			id: number;
			as: string;
			in: string;
			command: string;
			path: string[];
			options: Record<string, string>;
			focused: string;
	  }
	/** the user closed a modal without submitting */
	| { type: "dismiss"; as: string };

export type ServerMessage =
	| { type: "state"; state: DemoState }
	| {
			type: "autocomplete";
			id: number;
			choices: { name: string; value: string | number }[];
			error?: string;
	  };
