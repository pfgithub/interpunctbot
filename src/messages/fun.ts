import Info from "../Info";

export const funMessages = {
	fun_disabled: (info: Info): string => `Fun is not allowed on this server.`,
	ping: (info: Info): string => `<a:pingpong:482012177725653003>
> Took ${new Date().getTime() - info.other!.startTime}ms, handling ${
		info.other!.infoPerSecond
	} db requests per second`,
	command_not_found: (info: Info): string =>
		`Usage: \`${info.prefix} fun enable|disable\`.
> More Info: <https://interpunct.info/fun>`,
	fun_has_been_enabled: (info: Info): string => `Fun enabled.
> Try it out with \`ip!${
		["minesweeper", "connect4", "checkers", "trivia"][
			Math.floor(Math.random() * 4)
		]
	}\``,
	fun_has_been_disabled: (info: Info): string =>
		`Fun is no longer allowed on this server.`,
	minesweeper_usage: (
		info: Info,
		difficulties: string[],
		modes: string[],
	): string => `Usage: \`${info.prefix}minesweeper [optional ${difficulties.join(
		"|",
	)} = medium] [optional ${modes.join(
		"|",
	)} = customemojis] [optional WIDTHxHEIGHT = 10x10] [optional difficulty% = 15%]\`
> More Info: <https://interpunct.info/minesweeper>`,
};
