// The name Discord shows for someone in a server: their nickname there, else their display
// name, else their username. Discord's payloads spell the display name `global_name`, the
// framework's users `globalName`; callers pass whichever they have.

export function shownName(who: {
	nick?: string | null;
	globalName?: string | null;
	username: string;
}): string {
	return who.nick ?? who.globalName ?? who.username;
}
