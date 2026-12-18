// The flow format: a world (a server with roles, channels, members and settings) and the
// steps a user takes in it. A flow is JSON (demo/flows/*.json) so the demo UI can step
// through it and vitest can run it (tests/scenarios/flows.test.ts) the same way. Only
// Discord's protocol is used, through the fake Discord, so a flow runs on any build of
// the bot. demo/README.md describes the format.

/** Permission names as in discord-api-types' PermissionFlagsBits ("ManageGuild", …). */
type PermissionName = string;

type WorldRole = {
	name: string;
	permissions?: PermissionName[];
	mentionable?: boolean;
};

export type WorldOverwrite = {
	/** a role name ("@everyone" for everyone, "@bot" for the bot's role) or a user name */
	for: string;
	allow?: PermissionName[];
	deny?: PermissionName[];
};

export type WorldChannel = {
	name: string;
	/** default "text" */
	type?: "text" | "category" | "announcement";
	/** the category it is in */
	parent?: string;
	topic?: string;
	overwrites?: WorldOverwrite[];
};

type WorldUser = {
	name: string;
	/** the server's owner (one user; default the first) */
	owner?: boolean;
	roles?: string[];
};

/** A message that was there before the bot joined (no gateway event). */
type WorldMessage = {
	in: string;
	/** a user's name, or "@bot" for one the bot posted (an older version of it) */
	from: string;
	content: string;
	/** its components, as Discord sends them (an older version's buttons) */
	components?: unknown[];
};

export type World = {
	/** the server's name */
	guild?: string;
	/** "all" (default: everything but Administrator) or a list */
	botPermissions?: "all" | PermissionName[];
	roles?: WorldRole[];
	channels?: WorldChannel[];
	users?: WorldUser[];
	/** the bot's role above the world's roles (it's created first, so it's below them otherwise) */
	botRoleOnTop?: boolean;
	/** custom emoji names */
	emojis?: string[];
	messages?: WorldMessage[];
	/** the channel where Discord posts "X joined the server" (none by default) */
	systemChannel?: string;
	/**
	 * what third-party sites the bot asks answer (the fake's `external`; the sites are the ones
	 * sim/start-bot/no-network.cjs lists), by "host/path?query" without https:// (a key ending
	 * in * matches any URL that starts with the rest); a JSON value is sent as
	 * application/json, a string as text
	 */
	external?: { [url: string]: unknown };
	/**
	 * steps run before the flow starts, e.g. the owner setting things up with commands; rows
	 * like the story's where the two sides set it up differently
	 */
	setup?: FlowItem[];
};

/**
 * Which message a step acts on, in the step's channel, among the messages its user sees.
 * Default: the newest one that has what the step needs (the button, the select, …).
 */
export type MessageRef = {
	/** "bot", or a user's name */
	from?: string;
	/** text the message shows (content, embeds, components) */
	contains?: string;
	/** 1 = the newest message, 2 = the one before, … */
	last?: number;
};

type StepBase = {
	/** the user acting (a world user's name); default: the previous step's */
	as?: string;
	/** the channel (a name; may use templates); default: the previous step's */
	in?: string;
	/** shown in the demo next to the step */
	note?: string;
	/** wait for the bot to answer and go quiet afterwards (default true) */
	wait?: boolean;
	/**
	 * a click, select, react, menu or submit whose message (or form) may not be there (a
	 * button only one of two builds shows): then the step is skipped, not failed
	 */
	optional?: boolean;
};

/** Expected state after the step before it. */
export type Expectation = {
	/** the newest message `as` sees in the channel */
	last?: MessageMatch;
	/** a channel with this name exists (templates allowed) */
	channel?: string;
};

type MessageMatch = {
	from?: string;
	/** substrings of the message's text (as the transcript shows it) */
	contains?: string | string[];
	ephemeral?: boolean;
	/** labels of the buttons, in order (all of them) */
	buttons?: string[];
};

export type Step = StepBase &
	(
		| {
				send: string;
				/** typed into the chat box but not sent: a later `enter` step sends it */
				draft?: boolean;
				/** a picture posted with it: its file name (an image attachment) */
				picture?: string;
				/** sent as a reply to this message (Discord's Reply on it) */
				replyTo?: MessageRef;
		  }
		| {
				/** "msgs send": the command and its subcommand (group) */
				slash: string;
				options?: Record<string, string | number | boolean>;
				/** typed into the chat box but not sent: a later `enter` step sends it */
				draft?: boolean;
		  }
		/** the user presses Enter in the chat box: sends what a `draft` step typed there */
		| { enter: true }
		| {
				/** a button's label (or emoji, or "emoji label"), or its position: 1 = the message's first button */
				click: string | number;
				on?: MessageRef;
		  }
		| {
				/** option labels or values; users', roles' or channels' names for those selects */
				select: string[];
				placeholder?: string;
				on?: MessageRef;
		  }
		| {
				/** the modal the bot last opened for this user: field label (or custom_id) → value */
				submit: Record<string, string | boolean | string[]>;
				/**
				 * the fields are filled in but the form isn't submitted: a later `submit` step
				 * (with more fields, or `{}`) submits it with these answers
				 */
				draft?: boolean;
		  }
		| { react: string; on?: MessageRef }
		| {
				/** a message context-menu command (Apps → name) */
				menu: string;
				on?: MessageRef;
		  }
		| { pause: number }
		/** a new user (this name) joins the server */
		| { join: string }
		/** a member (a world user's or a joined user's name) leaves the server */
		| { leave: string }
		| { expect: Expectation }
		/** the user makes a channel in Discord's own settings (not with the bot) */
		| { createChannel: WorldChannel }
		/** the user sets a channel's permissions in Discord's own settings: these replace its overwrites */
		| {
				editPermissions: {
					channel: string;
					overwrites: WorldOverwrite[];
				};
		  }
		/**
		 * a story's path stops here: the task can't be done this way (e.g. the bot before a
		 * change has no way to do it); the side's later steps are skipped
		 */
		| { giveUp: string }
		/** nothing: a pair's side that has nothing to do for the other side's steps, and why */
		| { nothing: string }
	);

type UnionToIntersection<U> = (
	U extends unknown ? (x: U) => void : never
) extends (x: infer I) => void
	? I
	: never;

/**
 * A step read as if it had every kind's fields: for code that reads a step's fields by name
 * after stepKind() (or an `in` check) says which kind it is. Only that kind's fields are there.
 */
export type StepFields = UnionToIntersection<Step>;

/** The steps of one kind: StepOf<"click"> has `click`. */
export type StepOf<K extends StepKind> = Extract<Step, Record<K, unknown>>;

/**
 * One row of a user story: a step on the bot before a change (`before`, the left side)
 * and its equivalent on the bot after it (`after`, the right side). Each side is one step
 * or a list of steps that together do the same thing as the other side's, so the two
 * stay in step: the left side plays its row, then the right side plays its row, then the
 * next row. The steps around a pair are shared, and both sides meet there.
 */
type Pair = {
	before: Step | Step[];
	after: Step | Step[];
	/** shown above the row */
	note?: string;
};

export type FlowItem = Step | Pair;

/** Which path a side plays: a single side plays "after". */
export type Role = "before" | "after";

/** The path side `side` of `sides` plays: with two, the left one plays "before". */
export function roleOf(side: number, sides: number): Role {
	return sides === 2 && side === 0 ? "before" : "after";
}

function isPair(item: FlowItem): item is Pair {
	return "before" in item && "after" in item;
}

/** One row of the flow: the steps each side plays in it (one each for a shared step). */
export type Row = {
	shared: boolean;
	before: Step[];
	after: Step[];
	/** a pair's note */
	note?: string;
};

/** The world's setup steps on `role`'s side. */
export function setupFor(world: { setup?: FlowItem[] }, role: Role): Step[] {
	return (world.setup ?? []).flatMap((item) =>
		isPair(item) ? [item[role]].flat() : [item],
	);
}

/** The flow as rows: a shared step plays the same step on each side. */
export function rows(flow: { steps: FlowItem[] }): Row[] {
	return flow.steps.map((item): Row => {
		if (!isPair(item))
			return { shared: true, before: [item], after: [item] };
		return {
			shared: false,
			before: [item.before].flat(),
			after: [item.after].flat(),
			...(item.note ? { note: item.note } : {}),
		};
	});
}

/** The steps one path takes, in order. */
export function stepsFor(flow: { steps: FlowItem[] }, role: Role): Step[] {
	return rows(flow).flatMap((r) => r[role]);
}

/**
 * Worlds a flow names instead of writing them out (`"world": "you"`): the default world's roles
 * and channels (runner.ts DEFAULT_WORLD) with these users. Most examples need nothing else.
 */
const WORLD_PRESETS = new Map<string, World>([
	["you", { users: [{ name: "you", owner: true }] }],
	[
		"alice and bob",
		{
			users: [{ name: "alice", owner: true }, { name: "bob" }],
		},
	],
]);

export type Flow = {
	name: string;
	description?: string;
	/** in the JSON, also a preset's name (WORLD_PRESETS); parseFlow gives the world it names */
	world?: World;
	/**
	 * an example (demo/flows/examples/): the command whose website page shows how the
	 * channel ends up (tests/scenarios/help-site.test.ts)
	 */
	command?: string;
	/**
	 * an example of a command that has a slash and a text form: the form it uses, so the
	 * website shows it when its readers choose that form (each form has its own examples)
	 */
	form?: "slash" | "text";
	/** the flow pings @everyone/@here or a role on purpose (tests fail on these otherwise) */
	allowPings?: boolean;
	/** steps, and pairs of a user story's before and after steps */
	steps: FlowItem[];
};

const ACTIONS = [
	"send",
	"slash",
	"enter",
	"click",
	"select",
	"submit",
	"react",
	"menu",
	"pause",
	"join",
	"leave",
	"expect",
	"createChannel",
	"editPermissions",
	"giveUp",
	"nothing",
] as const;
export type StepKind = (typeof ACTIONS)[number];

/** Which kind of step this is (its one action key). */
export function stepKind(step: Step): StepKind {
	const kinds = ACTIONS.filter((k) => k in step);
	if (kinds.length !== 1)
		throw new Error(
			`a step has exactly one of ${ACTIONS.join(", ")}: ${JSON.stringify(step)}`,
		);
	return kinds[0]!;
}

/** Check a parsed JSON value is a flow; throws with what is wrong. */
export function parseFlow(value: unknown, source = "flow"): Flow {
	const fail = (why: string): never => {
		throw new Error(`${source}: ${why}`);
	};
	if (typeof value !== "object" || value == null) fail("not an object");
	const json = value as Omit<Flow, "world"> & { world?: World | string };
	const preset = (name: string): World =>
		structuredClone(WORLD_PRESETS.get(name)) ??
		fail(
			`no world preset "${name}" (there are ${[...WORLD_PRESETS.keys()].map((k) => `"${k}"`).join(", ")})`,
		);
	const f: Flow =
		typeof json.world === "string"
			? { ...json, world: preset(json.world) }
			: (json as Flow);
	if (typeof f.name !== "string") fail("no name");
	if (f.form !== undefined && f.form !== "slash" && f.form !== "text")
		fail(`form "${String(f.form)}": "slash" or "text"`);
	if (!Array.isArray(f.steps)) fail("no steps");
	const stepsOf = (items: FlowItem[], where: string) =>
		items.flatMap((item, row) => {
			if (typeof item !== "object" || item == null)
				return fail(`${where}${row + 1}: not a step`);
			if (!("before" in item) && !("after" in item)) return [item];
			// a row pairs a left step with its right step: neither side may be missing
			const side = (role: Role) => {
				const v = (item as Partial<Pair>)[role];
				const list = [v ?? []].flat();
				if (!list.length || list.some((x) => x == null))
					fail(
						`${where}${row + 1}: "${role}" has no step: each row pairs a step on the bot before the change with its equivalent after it (a list when it takes several steps); put a step that has no equivalent in the same row as its neighbour's`,
					);
				return list;
			};
			return [...side("before"), ...side("after")];
		});
	const steps = [
		...stepsOf(f.world?.setup ?? [], "setup row "),
		...stepsOf(f.steps, "row "),
	];
	steps.forEach((s, i) => {
		let kind: StepKind | undefined;
		try {
			kind = stepKind(s);
		} catch (e) {
			fail(`step ${i + 1}: ${(e as Error).message}`);
		}
		if ("picture" in s && kind !== "send")
			fail(`step ${i + 1}: only a send can post a picture`);
		if ("replyTo" in s && kind !== "send")
			fail(`step ${i + 1}: only a send can be a reply`);
		if (
			"draft" in s &&
			kind !== "send" &&
			kind !== "slash" &&
			kind !== "submit"
		)
			fail(`step ${i + 1}: only send, slash and submit can be a draft`);
	});
	return f;
}

/** A one-line description of a step, for the demo's step list and errors. */
export function describeStep(step: Step): string {
	const who =
		(step.optional ? "(if there is one) " : "") +
		(step.as ? `${step.as}: ` : "");
	const where = step.in ? ` (#${step.in})` : "";
	const s = step as StepFields;
	switch (stepKind(step)) {
		case "send":
			return s.draft
				? `${who}types "${s.send}" (doesn't send it yet)${where}`
				: `${who}sends "${s.send}"${s.picture ? ` with a picture (${s.picture})` : ""}${s.replyTo ? " as a reply" : ""}${where}`;
		case "slash": {
			const opts = Object.entries(s.options ?? {})
				.map(([k, v]) => ` ${k}:${String(v)}`)
				.join("");
			return s.draft
				? `${who}types /${s.slash}${opts} (doesn't send it yet)${where}`
				: `${who}/${s.slash}${opts}${where}`;
		}
		case "enter":
			return `${who}presses Enter: sends what they typed${where}`;
		case "click":
			return typeof s.click === "number"
				? `${who}clicks button ${s.click}${where}`
				: `${who}clicks [${s.click}]${where}`;
		case "select":
			return `${who}chooses ${s.select.join(", ")}${where}`;
		case "submit": {
			const fields = Object.keys(s.submit);
			if (s.draft)
				return `${who}fills in the form (${fields.join(", ")})`;
			return fields.length
				? `${who}submits the form (${fields.join(", ")})`
				: `${who}submits the form`;
		}
		case "react":
			return `${who}reacts ${s.react}${where}`;
		case "menu":
			return `${who}right-click → Apps → ${s.menu}${where}`;
		case "pause":
			return `wait ${s.pause} ms`;
		case "join":
			return `${s.join} joins the server`;
		case "leave":
			return `${s.leave} leaves the server`;
		case "expect":
			return `checks that ${expectText(s.expect)}`;
		case "createChannel":
			return `${who}makes the ${s.createChannel.type === "category" ? "category" : "channel"} ${s.createChannel.name} in Discord's settings`;
		case "editPermissions":
			return `${who}sets the permissions of ${s.editPermissions.channel} in Discord's settings`;
		case "giveUp":
			return `gives up: ${s.giveUp}`;
		case "nothing":
			return `nothing to do here: ${s.nothing}`;
	}
}

/** An expectation in words: "the last message says "x"", "#y exists". */
function expectText(e: Expectation): string {
	const parts: string[] = [];
	if (e.last) {
		const m = e.last;
		const said = [m.contains ?? []].flat().map((c) => `"${c}"`);
		const bits = [
			m.from ? `is from ${m.from}` : "",
			said.length ? `says ${said.join(", ")}` : "",
			m.ephemeral === true ? "is only shown to them" : "",
			m.ephemeral === false ? "is shown to everyone" : "",
			m.buttons ? `has ${m.buttons.map((b) => `[${b}]`).join(" ")}` : "",
		].filter(Boolean);
		parts.push(`the last message ${bits.join(" and ") || "exists"}`);
	}
	if (e.channel) parts.push(`#${e.channel} exists`);
	return parts.join(", and ") || "nothing";
}
