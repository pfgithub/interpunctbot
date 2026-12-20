// UX PROPOSAL (branch only): the autodelete panel shows a rule per thing it does, so rules
// from the old commands that differ only in where or whose messages they delete become one
// rule of parts (`match`, src/bot/features/autodelete/panel.ts). For example, "delete in
// #demo after 5 seconds" and "delete in #other after 5 seconds" become "delete in #demo and
// #other after 5 seconds".
//
// Merged together: channel rules with the same time (their channels), text-only rules with
// the same time (their channels), and user, role and prefix rules with the same time and the
// same channels (their users, roles or prefixes). Rules must also keep the same roles'
// messages. A rule with no partner, one that only applies to some roles, a counting rule and
// an autopublish rule stay as they are. The merged rule takes the first one's id and place;
// a channel it was paused in stays paused.
//
// A merged channel or text-only rule also deletes in the channels' threads, as every rule of
// parts does.

/** The same list, in a stable order (for comparing). */
const sorted = (xs) => [...(xs ?? [])].sort().join(",");

/** What a rule must share with another to merge with it, or undefined if it can't merge. */
function groupKey(r) {
	if (typeof r.duration !== "number") return undefined;
	if (r.apply_roles?.include_only?.length) return undefined;
	const keep = sorted(r.apply_roles?.exclude);
	switch (r.type) {
		case "channel":
		case "textonly":
			return `${r.type}|${r.duration}|${keep}`;
		case "user":
		case "role":
		case "prefix":
			return `${r.type}|${r.duration}|${keep}|${sorted(r.only_channels)}`;
		default:
			return undefined;
	}
}

const uniq = (xs) => [...new Set(xs)];

/** One `match` rule doing what all of `rules` (one group) did. */
function merged(rules) {
	const [first] = rules;
	const only = first.only_channels ?? [];
	const rule = {
		type: "match",
		id: first.id,
		duration: first.duration,
		channels:
			first.type === "channel" || first.type === "textonly"
				? uniq(rules.map((r) => r.channel))
				: only,
		users: first.type === "user" ? uniq(rules.map((r) => r.user)) : [],
		roles: first.type === "role" ? uniq(rules.map((r) => r.role)) : [],
		messages:
			first.type === "textonly"
				? { type: "textonly" }
				: first.type === "prefix"
					? {
							type: "prefix",
							prefixes: uniq(rules.map((r) => r.prefix)),
						}
					: { type: "all" },
	};
	if (first.apply_roles?.exclude?.length)
		rule.apply_roles = {
			exclude: first.apply_roles.exclude,
			include_only: [],
		};
	const paused = uniq(rules.flatMap((r) => r.paused_channels ?? []));
	if (paused.length) rule.paused_channels = paused;
	return rule;
}

/** The rules, with those that can merge merged (exported for its test). */
function mergeRules(rules) {
	const groups = new Map();
	for (const r of rules) {
		const k = groupKey(r);
		if (k === undefined) continue;
		if (!groups.has(k)) groups.set(k, []);
		groups.get(k).push(r);
	}
	const out = [];
	for (const r of rules) {
		const k = groupKey(r);
		const group = k === undefined ? undefined : groups.get(k);
		if (!group || group.length < 2) out.push(r);
		else if (group[0] === r) out.push(merged(group));
	}
	return out;
}

const BATCH = 500;

exports.up = async (knex) => {
	let after = "";
	for (;;) {
		const rows = await knex("guilds")
			.where("id", ">", after)
			.whereNotNull("autodelete")
			.orderBy("id")
			.limit(BATCH)
			.select("id", "autodelete");
		if (rows.length === 0) return;
		for (const row of rows) {
			let field;
			try {
				field =
					typeof row.autodelete === "string"
						? JSON.parse(row.autodelete)
						: row.autodelete;
			} catch {
				continue;
			}
			if (!field || !Array.isArray(field.rules)) continue;
			const rules = mergeRules(field.rules);
			if (rules.length === field.rules.length) continue;
			await knex("guilds")
				.where("id", row.id)
				.update({ autodelete: JSON.stringify({ ...field, rules }) });
		}
		after = rows[rows.length - 1].id;
	}
};

// the merged rules can't be told apart from rules made in the panel
exports.down = async () => {};

exports.mergeRules = mergeRules;
