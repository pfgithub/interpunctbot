// The website build's "every command has an example" check (src/docs/sitegen.ts). Pure:
// it gets the docs as plain data, so tests/unit/docs-examples-check.test.ts can test it.

export type ExampleCheckInput = {
	/** commands with a help page of their own */
	commands: {
		name: string;
		hidden?: boolean;
		/** hand-written examples on the page */
		examples: number;
		/** why it has none (CommandDocs.noExamples) */
		noExamples?: string;
	}[];
	/**
	 * slash-only commands documented on another page (`docs: { page: false }`): the text
	 * command's page with the same name, or a guide page titled with the command's name
	 */
	pageless: string[];
	/** guide and topic pages */
	pages: { title: string; body: string; hidden?: boolean }[];
	/** the command of each recorded example (src/docs/examples.ts) */
	recorded: string[];
};

/** What's missing, one line per problem; empty when every command has an example. */
export function exampleProblems(input: ExampleCheckInput): string[] {
	const problems: string[] = [];
	const recorded = new Set(input.recorded);
	const withExamples = new Set(
		input.commands
			.filter((c) => c.examples > 0 || recorded.has(c.name))
			.map((c) => c.name),
	);
	for (const c of input.commands) {
		if (c.hidden || c.noExamples !== undefined || withExamples.has(c.name))
			continue;
		problems.push(`${c.name}: no example`);
	}
	for (const name of input.pageless) {
		if (recorded.has(name) || withExamples.has(name)) continue;
		const page = input.pages.find((p) => !p.hidden && p.title === name);
		if (page?.body.includes("{ExampleUserMessage")) continue;
		problems.push(
			`${name}: no example (record one, or document it on a page titled "${name}" with an example)`,
		);
	}
	const names = new Set([
		...input.commands.map((c) => c.name),
		...input.pageless,
	]);
	for (const name of recorded)
		if (!names.has(name))
			problems.push(`recorded example for unknown command "${name}"`);
	return [...new Set(problems)];
}
