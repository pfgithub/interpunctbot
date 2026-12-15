// The help entry of a test, debug or owner command: its path and one line, with no examples,
// hidden from the website and the help menu.

export const hiddenDocs = (path: string, description: string) => ({
	path,
	description,
	examples: [],
	hidden: true as const,
});
