// Quickrank's guide pages and error pages.

import type { DocsPage } from "../../framework";

const mainPath = "/help/quickrank";

export const docsPages: DocsPage[] = [
	{
		path: "/help/quickrank",
		title: "Quickrank",
		summary:
			"Let moderators give ranks from a member's message, by name or by a reaction.",
		body: `{Title|Quickrank}

Quickrank lets your moderators give members one or more roles quickly:
- by reacting to the member's message with a rank emoji, then ✅: the quickest way
- from the member's message: right-click it (or long-press it), then Apps → interpunct, then the rank
- by name, with {Command|rank}

A rank can also give other roles with it, so ranking someone SUB-10 can give SUB-15 and SUB-20 as well.

{Heading|What it looks like}
Apps → interpunct on a member's message has a button for each rank you may give: one tap gives it. When there are more ranks than fit, or timed ranks, **Give a rank** there opens every rank and a box for the member's time. The announcement is a reply to the member's message, and you get a private Undo.
{ExampleUserMessage|rank {Atmention|member} sub-10}
{ExampleBotMessage|{Atmention|member}, You were given the roles {Role|SUB-10}, {Role|SUB-15}, and {Role|SUB-20} by {Atmention|moderator}}

In a ticket, the first message has a rank menu: the ranks you pick go to the member who opened the ticket.

{Heading|Who can rank}
- Members with Manage Roles: the roles below their highest role.
- Members with the roles chosen under "Who can give ranks" in {Command|quickrank}: every rank.

{Interpunct} needs Manage Roles, and its highest role must be above the roles it gives.

{Heading|Set it up}
{Command|quickrank} opens the server's ranks. **Add a rank** asks for its role, the names typed after {Command|rank}, an emoji, a time and the ranks it also gives; **Edit** on a rank changes or deletes it. See {LinkDocs|/help/quickrank/setup}.

{Heading|Commands}
{CmdSummary|quickrank}
{CmdSummary|rank}

{Heading|Common problems}
- Reacting does nothing: rank emojis must be custom emojis from this server, and you need Manage Roles or a role that may give ranks.
- "I can't give that role: it isn't below my highest role." → Move {Interpunct}'s role above the rank roles in Server Settings → Roles.
- ":x: I do not have permission to manage @role." (after a reaction) → Move {Interpunct}'s role above that role in Server Settings → Roles.
- ":x: You do not have permission to manage @role." (after a reaction) → You need Manage Roles with your highest role above that role, or a role that may give ranks.
- {Command|rank} says it couldn't find the member: they aren't on the server any more.
- More errors: {LinkDocs|/errors/quickrank}`,
	},
	{
		path: "/help/quickrank/setup",
		title: "Quickrank setup",
		summary:
			"Set up rank names, emojis, times and what each rank also gives.",
		body: `{Title|Quickrank setup}

This example sets up three speedrun ranks, {Role|SUB-10}, {Role|SUB-15} and {Role|SUB-20}, where SUB-10 also gives the other two. You need Manage Server (or the bot manager role) to set them up, and Manage Roles with your highest role above each rank role.

{Heading|1. Check inter·punct's role}
In Server Settings → Roles, give {Interpunct} Manage Roles and drag its role above the rank roles.

{Heading|2. Add the ranks}
Open {Command|quickrank} and press **Add a rank** for each one: pick the role, give it names (like sub-10), and, if you like, a custom emoji from this server and a time (under 10 minutes for SUB-10). Under "Also gives", pick the ranks that come with it: SUB-15 and SUB-20 for SUB-10. The page reads the rank back as a sentence before you save it.

{Heading|3. Let a role rank without Manage Roles (optional)}
Under "Who can give ranks" on the panel, pick a role like {Role|Verifiers}. Members with it can give every rank, so don't make admin roles ranks.

{Heading|4. Try it}
React to a member's message with a rank's emoji, then ✅. Or right-click it, then Apps → interpunct, then the rank. To change or delete a rank, press **Edit** on it in {Command|quickrank}.`,
	},
	{
		path: "/errors/quickrank",
		title: "Quickrank errors",
		summary:
			"Errors from rank and the quickrank panel, and how to fix them.",
		body: `{Title|Quickrank errors}
{LinkSummary|/errors/quickrank/invalid-role}
{LinkSummary|/errors/quickrank/invalid-member}
{LinkSummary|/errors/quickrank/invalid-sub-time}
{LinkSummary|/errors/quickrank/deleted-role}
{LinkSummary|/errors/quickrank/name/comma-not-allowed}
{LinkSummary|/errors/quickrank/name-already-used}
{LinkSummary|/errors/quickrank/emoji-already-used}`,
	},
	{
		path: "/errors/quickrank/invalid-role",
		error: {
			overview:
				"I don't know that rank. See the rank names in {Command|quickrank}.",
			detail: "Rank names are set in {Command|quickrank}; separate several names with commas.",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/invalid-member",
		error: {
			overview: "I could not find that member on this server.",
			detail: "Mention the member (or use their ID) as the first argument of {Command|rank}.",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/invalid-sub-time",
		error: {
			overview: "I need a number of minutes after sub, like sub-10.",
			detail: "",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/deleted-role",
		error: {
			overview:
				"One of the roles that rank gives was deleted. Delete the rank in {Command|quickrank} (Edit, then Delete this rank) and add it again with the new role.",
			detail: "",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/name/comma-not-allowed",
		error: {
			overview:
				"Rank names can't contain commas: {Command|rank} uses commas to separate names.",
			detail: "",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/name-already-used",
		error: {
			overview:
				"That name is already used by another rank. Pick a different name, or see the existing names in {Command|quickrank}.",
			detail: "",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/emoji-already-used",
		error: {
			overview:
				"That emoji is already used by another rank. Pick a different emoji, or see the existing emojis in {Command|quickrank}.",
			detail: "",
			mainPath,
		},
	},
];
