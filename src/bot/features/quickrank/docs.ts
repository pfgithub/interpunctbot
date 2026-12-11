// Quickrank's guide pages and error pages.

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/errors/quickrank",
		title: "Quickrank Errors",
		summary: "errors",
		body: `{Title|Errors}
{LinkSummary|/errors/quickrank/invalid-role}`,
	},
	{
		path: "/help/quickrank",
		title: "Quickrank",
		summary: "allow moderators to rank people quickly",
		body: `{Title|Quickrank}
Quickrank can be set up to allow admins to rank people quickly on a server.

After setup, you can react like this:
{ExampleUserMessageNoPfx|Give me a rank
{Reaction|sub10|1} {Reaction|success|1}}
Or send a message like this:
{ExampleUserMessage|rank {Atmention|person} sub-10}
to give a user one or more roles
{ExampleBotMessage|{Atmention|person}, You were given the roles @🕐︎ SUB-10, @🕐︎ SUB-15, @🕐︎ SUB-20 by {Atmention|admin}}

{Comment|
{Heading|Basic Setup}
To add some roles to be used with the {Command|rank} command, they need to be given names.

To add some roles to react with emojis for, they need to be given emojis.
}

{LinkSummary|/help/quickrank/setup}

{Heading|Relevant Commands}
{CmdSummary|rank}
{CmdSummary|quickrank list}
{CmdSummary|quickrank add named}
{CmdSummary|quickrank add reaction}
{CmdSummary|quickrank add provides}
{CmdSummary|quickrank remove role}
{CmdSummary|quickrank set role}

{Heading|Errors}
{LinkSummary|/errors/quickrank}`,
	},
	{
		path: "/help/quickrank/setup",
		title: "Quickrank Setup",
		summary: "setup quickrank commands",
		body: `{Title|Setup}
To set up a system like the example above, first each role must be given either a name,  emoji, or both, and then a chain of provides must be set up.

{Bold|Reactions}:
{Blockquote|{ExampleUserMessage|quickrank add reaction {Emoji|sub10} @🕐︎ SUB-10}
{ExampleUserMessage|quickrank add reaction {Emoji|sub15} @🕐︎ SUB-15}
{ExampleUserMessage|quickrank add reaction {Emoji|sub20} @🕐︎ SUB-20}
You might also want to make it so these emojis are given to people as rewards for getting these roles, for more about that see {LinkDocs|/help/emoji}. Make sure you give your admin roles access to the emoji too though!}

{Bold|Names}:
{Blockquote|{ExampleUserMessage|quickrank add named {Code|sub-10} @🕐︎ SUB-10}
{ExampleUserMessage|quickrank add named {Code|sub-15} @🕐︎ SUB-15}
{ExampleUserMessage|quickrank add named {Code|sub-20} @🕐︎ SUB-20}
Note that the name must be surrounded in \`backticks\` if there are multiple words.}


{Bold|Provides}:
{Blockquote|If you give someone one role, provides will automatically add any other roles they need too. For example, if I rank someone sub-10 I also want to give them sub-15 and sub-20. Also, if I rank someone sub-15, I also want to give them sub-20. To do this, I can set up a provides chain so sub-10 provides sub-15 and sub-15 provides sub-20.
{ExampleUserMessage|quickrank add provides @🕐︎ SUB-10 -> @🕐︎ SUB-15}
{ExampleUserMessage|quickrank add provides @🕐︎ SUB-20 -> @🕐︎ SUB-20}
Now you can use the {Command|rank} command to give people the roles sub-10, 15, or 20, and you can also react to messages and click check mark to give people these roles quickly.}

If you make any mistakes, remove a role with
{CmdSummary|quickrank remove role}

To view the entire quickrank configuration, use
{CmdSummary|quickrank list}`,
	},
	{
		path: "/errors/quickrank/invalid-role",
		error: {
			overview:
				"I could not find that role. Make sure you spelled it right, and that it is configured with {LinkDocs|/help/quickrank} .",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/invalid-member",
		error: {
			overview: "I could not find that member on this server.",
			detail: "Mention the user (or use their ID) as the first argument of {Command|rank}.",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/invalid-sub-time",
		error: {
			overview:
				"That sub- time is not a number of minutes. Use it like `sub-10` for under 10 minutes.",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/deleted-role",
		error: {
			overview:
				"One of the roles that rank gives has been deleted. Remove it with {Command|quickrank remove role} and add it again.",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/name/comma-not-allowed",
		error: {
			overview:
				"Rank names can't contain commas, because {Command|rank} takes a comma separated list of names.",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/name-already-used",
		error: {
			overview:
				"That name is already used by another rank. Pick a different name, or see the existing names with {Command|quickrank list}.",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
	{
		path: "/errors/quickrank/emoji-already-used",
		error: {
			overview:
				"That emoji is already used by another rank. Pick a different emoji, or see the existing emojis with {Command|quickrank list}.",
			detail: "",
			mainPath: "/help/quickrank",
		},
	},
];
