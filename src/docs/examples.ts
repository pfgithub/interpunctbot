// Examples for the website's command pages. Each one is run against the real bot by
// tests/scenarios/docs-examples.test.ts, which records the bot's real reply into
// website/src/generated/examples.json (and fails if the committed file is out of date).
// Pure data: no imports, so the test can load it without starting the bot.
//
// In `text`, {#general} is the example channel. `setup` is shown on the website.

export type SlashOption = {
	type: number;
	name: string;
	value?: string | number;
	options?: SlashOption[];
};

export type DocsExample = {
	/** the text command's name (the command definition's `name`) */
	command: string;
	/** what the example assumes, shown above it */
	setup?: string[];
	/** messages in the channel before the command (for purge) */
	messagesBefore?: number;
	/** run by a member without permissions instead of the server owner */
	asMember?: boolean;
	/** slash form: command name and option tree */
	slash?: { name: string; options?: SlashOption[] };
	/** text form, without the prefix */
	text?: string;
};

const sub = (name: string, options: SlashOption[] = []): SlashOption => ({
	type: 1,
	name,
	options,
});
const str = (name: string, value: string): SlashOption => ({
	type: 3,
	name,
	value,
});
const int = (name: string, value: number): SlashOption => ({
	type: 4,
	name,
	value,
});

export const docsExamples: DocsExample[] = [
	{
		command: "test",
		slash: { name: "test" },
		text: "test",
	},
	{
		command: "purge",
		setup: [
			"You have Manage Messages; there are 5 messages in the channel.",
		],
		messagesBefore: 5,
		slash: { name: "purge", options: [int("count", 3)] },
		text: "purge 3",
	},
	{
		command: "set prefix",
		setup: ["You manage the server."],
		slash: { name: "set", options: [sub("prefix", [str("to", "!")])] },
		text: "set prefix !",
	},
	{
		command: "set prefix",
		setup: ["You don't have Manage Server."],
		asMember: true,
		slash: { name: "set", options: [sub("prefix", [str("to", "!")])] },
	},
	{
		command: "fun",
		setup: ["You manage the server."],
		slash: { name: "set", options: [sub("fun", [str("to", "disable")])] },
		text: "fun disable",
	},
	{
		command: "help",
		slash: { name: "help", options: [str("command", "purge")] },
		text: "help purge",
	},
	{
		command: "help",
		text: "help nonsense",
	},
	{
		command: "slowmode set",
		setup: ["You have Manage Channels."],
		text: "slowmode set {#general} 5s",
	},
	{
		command: "ticket setup",
		slash: { name: "ticket", options: [sub("setup")] },
	},
	{
		command: "ticket diagnose",
		setup: ["You manage the server; tickets aren't set up yet."],
		slash: { name: "ticket", options: [sub("diagnose")] },
		text: "ticket diagnose",
	},
	{
		command: "quickrank list",
		setup: ["Quickrank isn't set up yet."],
		slash: { name: "quickrank", options: [sub("list")] },
		text: "quickrank list",
	},
	{
		command: "autoban list",
		setup: ["You manage the server; no words are added yet."],
		text: "autoban list",
	},
	{
		command: "set showerrors",
		setup: ["You manage the server."],
		slash: {
			name: "set",
			options: [sub("show_errors", [str("to", "admins")])],
		},
		text: "set showerrors admins",
	},
	{
		command: "messages set welcome",
		setup: ["You manage the server."],
		text: "messages set welcome {#general} Welcome {Mention}! Say hi.",
	},
	{
		command: "randomword",
		setup: ["The text form takes no word."],
		text: "randomword banana",
	},
	{
		command: "vdb",
		text: "vdb apropos word",
	},
	{
		command: "command add",
		setup: ["You manage the server."],
		text: "command add hello Hello there!",
	},
];
