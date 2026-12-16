// The demo page's state: what the server last sent, and what the player and the panes are doing.

import type { DemoState, StringsState } from "../../socket-messages.ts";
import type { Caption } from "../captions.ts";

/** The page's state: what the server last sent, and what the player and the panes are doing. */
export type PageState = {
	/** what the server last sent */
	state: DemoState | undefined;
	/** the user the page acts as */
	me: string;
	channelKey: string;
	/** actions go to both sides */
	mirror: boolean;
	/** the pane the chat box you type in is in (the others show one to animate); -1 none yet */
	docked: number;
	/** the animation of the move about to run; Next step during it finishes it */
	anim: AbortController | undefined;
	/** playing the flow (here: the server runs one move at a time) */
	playing: boolean;
	/**
	 * Where the move is: its animation plays, then the server runs it, then it's done (the
	 * pane says so and Next step is ready).
	 */
	phase: "idle" | "animating" | "running";
	/** a move just finished: Next step pulses until it's pressed */
	justDone: boolean;
	/** each side's caption over its pane: the step it plays and how far it got */
	captions: Map<number, Caption>;
	/** a chat box draft the user took into the composer (so its box no longer shows it) */
	adopted: string;
	/** A jump to a step in flight: where to, and whether the server has started it. */
	jump: { to: number; started: boolean } | undefined;
	/** the form draft each pane last put in its form: side → JSON */
	formDraftShown: Map<number, string>;
	/** waiting for the state to show something */
	waiters: (() => boolean)[];
	/** the side whose log shows */
	logSide: number;
	/** dismissed ephemeral messages */
	hidden: Set<string>;
	/** the modal on screen in each pane: side → "user:custom_id" */
	modalShown: Map<number, string>;
	/** slash command being filled in */
	slash:
		| { name: string; path: string[]; values: Map<string, string> }
		| undefined;
	/** what each pane last drew, to skip drawing it again */
	drawn: Map<string, string>;
	/** autocomplete requests the server hasn't answered: id → what takes the choices */
	pendingAutocomplete: Map<
		number,
		(choices: { name: string; value: string | number }[]) => void
	>;
	/** the next autocomplete request's id */
	nextId: number;
	autocompleteTimer: ReturnType<typeof setTimeout> | undefined;
	/** the scroll boxes the user scrolled up in (the others follow new content) */
	scrolledUp: Set<string>;
	/** the string review's state (npm run strings:review); undefined in a plain demo */
	strings: StringsState | undefined;
	/** the strings marked on the page now */
	stringsOnScreen: Set<string>;
	stringsFilter: "screen" | "waiting" | "all";
	stringsQuery: string;
	/** clicking a marked text opens its editor (else the page acts as usual) */
	stringsClick: boolean;
	/**
	 * the string being edited: its id, the text last saved for it (its id changes with its
	 * text), the strings sharing the clicked text, and where the editor opened
	 */
	stringEditor:
		| {
				id: string;
				saved: string;
				choices?: string[];
				at?: { x: number; y: number };
		  }
		| undefined;
};

/** The page's state as it starts. */
export function createPageState(): PageState {
	return {
		state: undefined,
		me: "",
		channelKey: "",
		mirror: true,
		docked: -1,
		anim: undefined,
		playing: false,
		phase: "idle",
		justDone: false,
		captions: new Map(),
		adopted: "",
		jump: undefined,
		formDraftShown: new Map(),
		waiters: [],
		logSide: 0,
		hidden: new Set(),
		modalShown: new Map(),
		slash: undefined,
		drawn: new Map(),
		pendingAutocomplete: new Map(),
		nextId: 1,
		autocompleteTimer: undefined,
		scrolledUp: new Set(),
		strings: undefined,
		stringsOnScreen: new Set(),
		stringsFilter: "screen",
		stringsQuery: "",
		stringsClick: true,
		stringEditor: undefined,
	};
}

export const logKinds = new Set(["step", "error", "rest", "gateway", "bot"]);
