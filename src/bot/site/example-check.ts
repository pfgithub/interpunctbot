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
		/** the examples its page shows (shown-examples.ts), by file name without .json */
		shown?: readonly string[];
	}[];
	/** the topic pages and the home page that show examples (shown-examples.ts) */
	pageExamples?: {
		path: string;
		shown: readonly string[];
		exists: boolean;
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
	const byFile = new Map(
		input.recorded.map((r) => [r.file.replace(/\.json$/, ""), r]),
	);
	/** the examples some page shows */
	const shownAnywhere = new Set<string>();
	const named = (where: string, files: readonly string[]) =>
		files.flatMap((f) => {
			shownAnywhere.add(f);
			const r = byFile.get(f);
			if (!r)
				problems.push(`${where}: shows ${f}, which isn't an example`);
			return r ? [r] : [];
		});
	for (const c of input.commands) {
		for (const r of input.recorded.filter((e) => e.command === c.name)) {
			if (r.form !== undefined && !c.forms.includes(r.form))
				problems.push(`${r.file}: ${c.name} has no ${r.form} form`);
			if (r.form === undefined && c.forms.length > 1)
				problems.push(
					`${r.file}: ${c.name} has a slash and a text form: say which it uses ("form")`,
				);
		}
		const mine = named(c.name, c.shown ?? []);
		for (const r of mine)
			if (r.command !== c.name)
				problems.push(
					`${c.name}: shows ${r.file}, an example of ${r.command}`,
				);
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
	for (const p of input.pageExamples ?? []) {
		if (!p.exists) problems.push(`${p.path}: no such page shows examples`);
		named(p.path, p.shown);
	}
	// examples of slash-only commands documented on another page are checked above
	const pageless = new Set(input.pageless);
	for (const r of input.recorded) {
		const file = r.file.replace(/\.json$/, "");
		if (!shownAnywhere.has(file) && !pageless.has(r.command))
			problems.push(
				`${r.file}: no page shows it (list it in src/bot/site/shown-examples.ts, or delete it)`,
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
