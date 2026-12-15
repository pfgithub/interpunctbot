// Adding an autodelete rule the way people do: the autodelete panel's "Add a rule" page,
// one menu per part (src/bot/features/autodelete/panel.ts), as flow steps (./panels.ts).

import type { Step } from "../../demo/flow/format";

export type RuleParts = {
	/** channels' or categories' names; none: every channel */
	in?: string[];
	/** users' or roles' names; none: anyone */
	from?: string[];
	/** none: every message */
	which?: "chat" | { prefixes: string[] };
	/** typed into Custom…, like "1s" or "2 days" */
	after: string;
	/** roles' names whose messages are kept */
	keep?: string[];
};

/**
 * The steps that fill in a rule on the panel's page and add it: on the newest panel the
 * user sees (open one first, with `{ slash: "autodelete" }` or the text command).
 */
export function addRuleSteps(rule: RuleParts): Step[] {
	return [
		{ click: "Add a rule" },
		...(rule.in ? [{ select: rule.in, placeholder: "Every channel" }] : []),
		...(rule.from ? [{ select: rule.from, placeholder: "Anyone" }] : []),
		...(rule.which === "chat"
			? [{ select: ["Chat only"], placeholder: "Which messages" }]
			: rule.which
				? [
						{
							select: ["Messages that start with some text…"],
							placeholder: "Which messages",
						},
						{
							submit: {
								"Starting with": rule.which.prefixes.join("\n"),
							},
						},
					]
				: []),
		{ select: ["Custom…"], placeholder: "Delete after" },
		{ submit: { "Delete after": rule.after } },
		...(rule.keep ? [{ select: rule.keep, placeholder: "No one" }] : []),
		{ click: "Add the rule" },
	];
}

/**
 * An autodelete delete rule as the bot stores it (src/bot/features/autodelete/storage.ts),
 * for a guild's row seeded before the bot reads it: every message, by anyone, in every
 * channel, unless `parts` says otherwise.
 */
export function storedDeleteRule(
	id: number,
	afterMs: number,
	parts: {
		channels?: string[];
		users?: string[];
		roles?: string[];
		messages?:
			{ type: "all" | "chat" } | { type: "prefix"; prefixes: string[] };
		keepRoles?: string[];
		onlyRoles?: string[];
	} = {},
) {
	return {
		type: "delete",
		id,
		channels: [],
		users: [],
		roles: [],
		messages: { type: "all" },
		afterMs,
		keepRoles: [],
		onlyRoles: [],
		disabled: false,
		pausedIn: [],
		...parts,
	};
}
