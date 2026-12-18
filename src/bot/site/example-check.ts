// The website build's "every command has an example" check (src/bot/site/sitegen.ts): a
// recorded one (demo/flows/examples/), and one in each form for a command with a slash and a
// text form, as the website shows the examples of the form its reader chose. Pure:
// it gets the docs as plain data, so tests/unit/bot/site/example-check.test.ts can test it.

export type ExampleCheckInput = {
	/** commands with a help page of their own */
	commands: {
		name: string;
		hidden?: boolean;
		/** the forms it has */
		forms: readonly Form[];
		/** why it has none (CommandDocs.noExamples) */
		noExamples?: string;
	}[];
	/**
	 * slash-only commands documented on another page (`docs: { page: false }`): the text
	 * command's page with the same name, or a guide page titled with the command's name
	 */
	pageless: string[];
	/** guide and topic pages */
	pages: { title: string; hasExample: boolean; hidden?: boolean }[];
	/** each example flow (demo/flows/examples/): its file, command and form */
	recorded: { file: string; command: string; form?: Form }[];
};

type Form = "slash" | "text";

/** What's missing, one line per problem; empty when every command has an example. */
export function exampleProblems(input: ExampleCheckInput): string[] {
	const problems: string[] = [];
	const recorded = new Set(input.recorded.map((r) => r.command));
	for (const c of input.commands) {
		const mine = input.recorded.filter((r) => r.command === c.name);
		for (const r of mine) {
			if (r.form !== undefined && !c.forms.includes(r.form))
				problems.push(`${r.file}: ${c.name} has no ${r.form} form`);
			if (r.form === undefined && c.forms.length > 1)
				problems.push(
					`${r.file}: ${c.name} has a slash and a text form: say which it uses ("form")`,
				);
		}
		if (c.hidden || c.noExamples !== undefined) continue;
		if (mine.length === 0) {
			problems.push(`${c.name}: no example`);
			continue;
		}
		if (c.forms.length > 1)
			for (const form of c.forms)
				if (!mine.some((r) => r.form === form))
					problems.push(`${c.name}: no example of its ${form} form`);
	}
	for (const name of input.pageless) {
		if (recorded.has(name)) continue;
		const page = input.pages.find((p) => !p.hidden && p.title === name);
		if (page?.hasExample) continue;
		problems.push(
			`${name}: no example (record one, or document it on a page titled "${name}" with an example)`,
		);
	}
	const names = new Set([
		...input.commands.map((c) => c.name),
		...input.pageless,
	]);
	for (const r of input.recorded)
		if (!names.has(r.command))
			problems.push(
				`${r.file}: recorded example for unknown command "${r.command}"`,
			);
	return [...new Set(problems)];
}
