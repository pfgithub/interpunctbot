// The /arg pages: how to give each kind of value to a command, and the error pages that
// argument errors link to. DG markup until Phase 5.

import type { DocsPage } from "../../framework";
import { errorPage, page } from "./pages";

export const argPages: DocsPage[] = [
	page(
		"/arg",
		"Using commands",
		"How to give channels, roles, users, times and other values to commands.",
		`{Title|Using commands}
Commands take values after their name, separated by spaces, in the order the command's usage shows. When you use a slash command, Discord asks for each value separately; the pages below matter most for text commands.

{LinkSummary|/arg/channel}
{LinkSummary|/arg/role}
{LinkSummary|/arg/user}
{LinkSummary|/arg/emoji}
{LinkSummary|/arg/message}
{LinkSummary|/arg/duration}
{LinkSummary|/arg/number}
{LinkSummary|/arg/enum}
{LinkSummary|/arg/word}
{LinkSummary|/arg/backtick}

When a value is missing or wrong, {Interpunct} replies with the command's usage, what went wrong, and links to the command's page and to the page about the error.`,
	),

	page(
		"/arg/channel",
		"Channels",
		"Give a channel by mentioning it or by its ID.",
		`{Title|Channels}
Type # and pick the channel, or paste its ID (right-click the channel → Copy Channel ID; needs Developer Mode in Discord's Advanced settings). Typing the channel's name without # doesn't work. The channel must be on this server, and threads aren't allowed.

{Heading|Examples}
{ExampleUserMessage|slowmode set {Channel|general} 10s}
{ExampleUserMessage|slowmode set 674791207544684577 10s}

{Heading|Errors}
{LinkSummary|/arg/channel/not-found}
{LinkSummary|/arg/channel/thread-not-allowed}`,
	),
	errorPage("/arg/channel/not-found", {
		overview:
			"I need a channel here. Type # and pick the channel, or use its ID.",
		detail: "The channel must be on this server. I can't find channels by name.",
		mainPath: "/arg/channel",
	}),
	errorPage("/arg/channel/thread-not-allowed", {
		overview:
			"This needs a channel, not a thread. Pick the channel the thread is in.",
		detail: "",
		mainPath: "/arg/channel",
	}),

	page(
		"/arg/role",
		"Roles",
		"Give a role by mentioning it, by its name, or by its ID.",
		`{Title|Roles}
Mention the role, type its name, or paste its ID. A name doesn't depend on case and may start with @. If no role has exactly that name, {Interpunct} looks for a role with a similar name.

The role is always the last value in a command: everything after the other values is read as the role.

{Heading|Examples}
{ExampleUserMessage|members {Atmention|Moderators}}
{ExampleUserMessage|members moderators}
{ExampleUserMessage|members mod}

{Heading|Errors}
{LinkSummary|/arg/role/not-found}
{LinkSummary|/arg/role/multiple-found}`,
	),
	errorPage("/arg/role/not-found", {
		overview:
			"I can't find that role. Mention it, type its exact name, or use its ID.",
		detail: "",
		mainPath: "/arg/role",
	}),
	errorPage("/arg/role/multiple-found", {
		overview:
			"More than one role matches that. Mention the role or use its ID.",
		detail: "",
		mainPath: "/arg/role",
	}),
	errorPage("/arg/role/multiple-found-fuzzy", {
		overview:
			"More than one role matches that. Mention the role or use its ID.",
		detail: "",
		mainPath: "/arg/role",
	}),

	page(
		"/arg/user",
		"Users",
		"Give a user by mentioning them or by their ID.",
		`{Title|Users}
Type @ and pick the user, or paste their user ID. Typing a username without @ doesn't work.

{Heading|Examples}
{ExampleUserMessage|autodelete add 10s user {Atmention|Mee6}}

{Heading|Errors}
{LinkSummary|/arg/user/not-found}`,
	),
	errorPage("/arg/user/not-found", {
		overview:
			"I need a user here. Type @ and pick them, or use their user ID.",
		detail: "",
		mainPath: "/arg/user",
	}),

	page(
		"/arg/emoji",
		"Emojis",
		"Give one of this server's custom emojis.",
		`{Title|Emojis}
Pick the emoji from the emoji menu, or paste its ID. It has to be a custom emoji from this server; Discord's built-in emojis and emojis from other servers don't work.

To get an emoji's ID, send it with a backslash in front, like {Code|\\\\:pog:}. Discord shows text like {Code|<:pog:443555771972845568>}; the number is the ID.

{Heading|Examples}
{ExampleUserMessage|emoji inspect {Emoji|sub10}}

{Heading|Errors}
{LinkSummary|/arg/emoji/not-found}`,
	),
	errorPage("/arg/emoji/not-found", {
		overview:
			"I need a custom emoji from this server here. Pick it from the emoji menu or use its ID.",
		detail: "",
		mainPath: "/arg/emoji",
	}),

	page(
		"/arg/message",
		"Message links",
		"Give a message by its link.",
		`{Title|Message links}
Right-click (or tap and hold) the message and pick Copy Message Link, then paste the link. The message must be on this server, in a channel {Interpunct} can see and read the history of.

{Heading|Errors}
{LinkSummary|/arg/message/not-found}
{LinkSummary|/arg/message/different-server}`,
	),
	errorPage("/arg/message/not-found", {
		overview:
			"I need a link to a message here. Right-click the message, pick Copy Message Link, and paste it.",
		detail: "",
		mainPath: "/arg/message",
	}),
	errorPage("/arg/message/different-server", {
		overview:
			"That message is on another server. Link a message from this server.",
		detail: "Message links don't work in DMs either.",
		mainPath: "/arg/message",
	}),

	page(
		"/arg/duration",
		"Times",
		"Give a length of time, like 10s, 5m or 1h 30m.",
		`{Title|Times}
Write a number followed by a unit, like {Code|10s}, {Code|5 minutes} or {Code|1.5h}. Combine several, with or without commas: {Code|1h 30m}, {Code|2 days, 3 hours}.

{Heading|Examples}
{ExampleUserMessage|remindme 10 minutes take the cake out}
{ExampleUserMessage|remindme 1d 12h renew the server boost}
{ExampleUserMessage|slowmode set {Channel|general} 30s}

{Heading|Units}
{LinkSummary|/arg/duration/units}

{Heading|Errors}
{LinkSummary|/arg/duration/not-found}
{LinkSummary|/arg/duration/bad-unit}
{LinkSummary|/arg/duration/in-the-past}`,
	),
	page(
		"/arg/duration/units",
		"Time units",
		"The units you can use in a length of time.",
		`{Title|Time units}
Units don't depend on case. Each line lists every spelling that works.

- Milliseconds: ms, milisecond, miliseconds
- Seconds: s, sec, secs, second, seconds
- Minutes: m, min, mins, minute, minutes
- Hours: h, hr, hrs, hour, hours
- Days: d, day, days
- Weeks: w, week, weeks
- Months (30.44 days): mo, month, months
- Years (365.24 days): y, yr, year, years`,
	),
	errorPage("/arg/duration/not-found", {
		overview: "I need a length of time here, like 10s, 5m or 1h.",
		detail: "",
		mainPath: "/arg/duration",
	}),
	errorPage("/arg/duration/bad-unit", {
		overview:
			"I don't know that unit. Use s, m, h, d, w, mo or y, like 10m.",
		detail: "{LinkSummary|/arg/duration/units}",
		mainPath: "/arg/duration",
	}),
	errorPage("/arg/duration/in-the-past", {
		overview:
			"That time is negative. Use a positive length of time, like 10m.",
		detail: "",
		mainPath: "/arg/duration",
	}),

	page(
		"/arg/number",
		"Numbers",
		"Give a number, like 25.",
		`{Title|Numbers}
Write the number with digits, like {Code|25}. Each command says which numbers it accepts.

{Heading|Examples}
{ExampleUserMessage|purge 25}

{Heading|Errors}
{LinkSummary|/arg/number/not-found}`,
	),
	errorPage("/arg/number/not-found", {
		overview: "I need a number here, written with digits, like 25.",
		detail: "",
		mainPath: "/arg/number",
	}),

	page(
		"/arg/enum",
		"Choices",
		"Pick one of a command's listed options.",
		`{Title|Choices}
Some values are one of a few words, like {Code|enable} or {Code|disable}. The command's usage lists them. Case doesn't matter.

{Heading|Examples}
{ExampleUserMessage|fun disable}

{Heading|Errors}
{LinkSummary|/arg/enum/not-found}`,
	),
	errorPage("/arg/enum/not-found", {
		overview: "Pick one of the options listed above.",
		detail: "",
		mainPath: "/arg/enum",
	}),

	page(
		"/arg/word",
		"Words",
		"Give a single word with no spaces.",
		`{Title|Words}
Some values are one word: everything up to the next space.

{Heading|Errors}
{LinkSummary|/arg/word/not-found}`,
	),
	errorPage("/arg/word/not-found", {
		overview: "I need a word here.",
		detail: "",
		mainPath: "/arg/word",
	}),

	page(
		"/arg/backtick",
		"Names with spaces",
		"Put a name that has spaces between backticks, like `gold pot`.",
		`{Title|Names with spaces}
When a command needs a name that can have spaces, put the name between backticks ({Code|\`}). Without backticks, the name is the first word.

A name in backticks can't contain these characters: * _ \` ~ \\\\ < > [ ' ( ) : and can't contain the words "everyone" or "here" (even inside a word, like "where").

{Heading|Examples}
{ExampleUserMessage|quickrank add named \`gold pot\` {Atmention|Gold Pot}}

{Heading|Errors}
{LinkSummary|/arg/backtick/not-found}
{LinkSummary|/arg/backtick/unsafe}`,
	),
	errorPage("/arg/backtick/not-found", {
		overview:
			"I need a name here. If it has spaces, put it between backticks, like \\`gold pot\\`.",
		detail: "",
		mainPath: "/arg/backtick",
	}),
	errorPage("/arg/backtick/unsafe", {
		overview:
			"That name has a character I can't use. Remove any * _ \\` ~ \\\\ < > [ ' ( ) : and the words everyone and here, then try again.",
		detail: "",
		mainPath: "/arg/backtick",
	}),
];
