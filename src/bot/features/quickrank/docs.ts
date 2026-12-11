// Quickrank's guide pages and error pages.

import type { DocsPage } from "../../framework";

const mainPath = "/help/quickrank";

export const docsPages: DocsPage[] = [
	{
		path: "/help/quickrank",
		title: "Quickrank",
		summary: "Let moderators give ranks with one command or a reaction.",
		body: `{Title|Quickrank}

Quickrank lets your moderators give members one or more roles quickly:
- by name, with {Command|rank}
- by reacting to the member's message with a rank emoji

A role can also give other roles with it, so ranking someone SUB-10 can give SUB-15 and SUB-20 as well.

{Heading|What it looks like}
{ExampleUserMessage|rank {Atmention|member} sub-10}
{ExampleBotMessage|{Atmention|member}, You were given the roles {Role|SUB-10}, {Role|SUB-15}, and {Role|SUB-20} by {Atmention|moderator}}
Or react to the member's message with the rank's emoji, then click the ✅ that {Interpunct} adds within a minute.

In a ticket, the first message has a Rank button: it shows the ranks you can give, and the ones you pick go to the member who opened the ticket.

{Heading|Who can rank}
- Members with Manage Roles: the roles below their highest role.
- Members with the quickrank role ({Command|quickrank set role}): every quickrank role.

{Interpunct} needs Manage Roles, and its highest role must be above the roles it gives.

{Heading|Set it up}
Follow {LinkDocs|/help/quickrank/setup}.

{Heading|Commands}
{CmdSummary|rank}
{CmdSummary|quickrank list}
{CmdSummary|quickrank add named}
{CmdSummary|quickrank add reaction}
{CmdSummary|quickrank add time}
{CmdSummary|quickrank add provides}
{CmdSummary|quickrank remove role}
{CmdSummary|quickrank set role}

{Heading|Common problems}
- Reacting does nothing: rank emojis must be custom emojis from this server, and you need Manage Roles or the quickrank role.
- "I can't give that role: it isn't below my highest role." → Move {Interpunct}'s role above the rank roles in Server Settings → Roles.
- ":x: I do not have permission to manage @role." (after a reaction) → Move {Interpunct}'s role above that role in Server Settings → Roles.
- ":x: You do not have permission to manage @role." (after a reaction) → You need Manage Roles with your highest role above that role, or the quickrank role.
- {Command|rank} says it couldn't find the member: they aren't on the server any more.
- More errors: {LinkDocs|/errors/quickrank}`,
	},
	{
		path: "/help/quickrank/setup",
		title: "Quickrank setup",
		summary: "Set up rank names, emojis and role chains step by step.",
		body: `{Title|Quickrank setup}

This example sets up three speedrun ranks, {Role|SUB-10}, {Role|SUB-15} and {Role|SUB-20}, where SUB-10 also gives the other two. You need Manage Server (or the bot manager role) for the setup commands, and Manage Roles with your highest role above each rank role.

{Heading|1. Check inter·punct's role}
In Server Settings → Roles, give {Interpunct} Manage Roles and drag its role above the rank roles.

{Heading|2. Give each rank a name}
{ExampleUserMessage|quickrank add named sub-10 {Role|SUB-10}}
{ExampleUserMessage|quickrank add named sub-15 {Role|SUB-15}}
{ExampleUserMessage|quickrank add named sub-20 {Role|SUB-20}}
In the text command, put a name with spaces in backticks, like {Code|\`gold pot\`}. Names can't contain commas.

{Heading|3. Give ranks an emoji (optional)}
{ExampleUserMessage|quickrank add reaction {Emoji|sub10} {Role|SUB-10}}
Use custom emojis from this server. Moderators then react with the emoji on a member's message and click ✅ to give the rank.

{Heading|4. Rank by time (optional)}
{ExampleUserMessage|quickrank add time <10m {Role|SUB-10}}
{ExampleUserMessage|quickrank add time <15m {Role|SUB-15}}
Then {Command|rank @member sub-12} gives every time rank of 12 minutes or more, here SUB-15.

{Heading|5. Chain ranks with provides}
{ExampleUserMessage|quickrank add provides {Role|SUB-10} -> {Role|SUB-15}}
{ExampleUserMessage|quickrank add provides {Role|SUB-15} -> {Role|SUB-20}}
Now ranking someone SUB-10 also gives SUB-15 and SUB-20, and SUB-15 also gives SUB-20.

{Heading|6. Let a role rank without Manage Roles (optional)}
{ExampleUserMessage|quickrank set role {Role|Verifiers}}
Members with that role can give every quickrank role, so don't add admin roles to quickrank.

{Heading|7. Check it}
{ExampleUserMessage|quickrank list}
To undo a mistake, {Command|quickrank remove role} removes a role's names, emoji, times and provides.`,
	},
	{
		path: "/errors/quickrank",
		title: "Quickrank errors",
		summary:
			"Errors from rank and the quickrank commands, and how to fix them.",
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
				"I don't know that rank. See the rank names with {Command|quickrank list}.",
			detail: "Rank names are set with {Command|quickrank add named}; separate several names with commas.",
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
				"One of the roles that rank gives was deleted. Remove it with {Command|quickrank remove role} and add the new role again.",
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
				"That name is already used by another rank. Pick a different name, or see the existing names with {Command|quickrank list}.",
			detail: "",
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/emoji-already-used",
		error: {
			overview:
				"That emoji is already used by another rank. Pick a different emoji, or see the existing emojis with {Command|quickrank list}.",
			detail: "",
			mainPath,
		},
	},
];
