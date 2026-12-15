// A slash command's options as Discord sends them in an interaction, for
// `discord.slashCommand`: a subcommand, a group, a string and a channel.

export const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
export const group = (name: string, options: unknown[]) => ({
	type: 2,
	name,
	options,
});
export const str = (name: string, value: string) => ({ type: 3, name, value });
export const chan = (name: string, value: string) => ({
	type: 7,
	name,
	value,
});
