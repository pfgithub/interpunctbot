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
