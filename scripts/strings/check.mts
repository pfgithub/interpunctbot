// Checking an entry's code before the string review saves it: the strings file must still
// type-check, and the entry must keep its type (what it takes and what it gives), which the
// code that uses it relies on. A TypeScript language service over the bot's tsconfig, so a
// check after the first one only checks what changed.

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export class Checker {
	private files = new Map<string, { code: string; version: number }>();
	private service: ts.LanguageService;
	constructor(private readonly root: string) {
		const configFile = path.join(root, "tsconfig.json");
		const config = ts.getParsedCommandLineOfConfigFile(
			configFile,
			{},
			{
				...ts.sys,
				onUnRecoverableConfigFileDiagnostic: (d) => {
					throw new Error(
						ts.flattenDiagnosticMessageText(d.messageText, "\n"),
					);
				},
			},
		);
		if (!config) throw new Error(`can't read ${configFile}`);
		const host: ts.LanguageServiceHost = {
			getCompilationSettings: () => config.options,
			getScriptFileNames: () => config.fileNames,
			getScriptVersion: (f) => String(this.files.get(f)?.version ?? 0),
			getScriptSnapshot: (f) => {
				const given = this.files.get(f)?.code;
				if (given !== undefined)
					return ts.ScriptSnapshot.fromString(given);
				return fs.existsSync(f)
					? ts.ScriptSnapshot.fromString(fs.readFileSync(f, "utf8"))
					: undefined;
			},
			getCurrentDirectory: () => root,
			getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
			fileExists: (f) => this.files.has(f) || ts.sys.fileExists(f),
			readFile: (f) => this.files.get(f)?.code ?? ts.sys.readFile(f),
			readDirectory: (...a) => ts.sys.readDirectory(...a),
			directoryExists: (d) => ts.sys.directoryExists(d),
			getDirectories: (d) => ts.sys.getDirectories(d),
		};
		this.service = ts.createLanguageService(host);
	}

	/** Give `file` (absolute) `code`; undefined: what is on disk. */
	private set(file: string, code: string | undefined): void {
		const version = (this.files.get(file)?.version ?? 0) + 1;
		if (code === undefined)
			this.files.set(file, {
				code: fs.readFileSync(file, "utf8"),
				version,
			});
		else this.files.set(file, { code, version });
	}

	/** The type of the value at `start`–`end` of `file` as it is now. */
	private typeAt(file: string, start: number, end: number): string {
		const program = this.service.getProgram();
		const source = program?.getSourceFile(file);
		if (!program || !source)
			throw new Error(`${file} isn't in the program`);
		let found: ts.Node | undefined;
		const visit = (n: ts.Node): void => {
			if (n.getStart(source) <= start && n.getEnd() >= end) {
				if (n.getStart(source) === start && n.getEnd() === end)
					found = n;
				ts.forEachChild(n, visit);
			}
		};
		visit(source);
		if (!found) throw new Error("can't find the entry in its file");
		const named =
			ts.isMethodDeclaration(found) || ts.isFunctionDeclaration(found)
				? (found.name ?? found)
				: found;
		const checker = program.getTypeChecker();
		return checker.typeToString(
			checker.getTypeAtLocation(named),
			undefined,
			ts.TypeFormatFlags.NoTruncation,
		);
	}

	/**
	 * What is wrong with `file` (relative) when the code at `start`–`end` is `code`: its
	 * type errors, and a changed type. Nothing: it can be saved.
	 */
	check(file: string, start: number, end: number, code: string): string[] {
		const full = path.join(this.root, file);
		this.set(full, undefined);
		const before = this.typeAt(full, start, end);
		const disk = fs.readFileSync(full, "utf8");
		this.set(full, disk.slice(0, start) + code + disk.slice(end));
		const first = disk.slice(0, start).split("\n").length - 1;
		try {
			const errors = [
				...this.service.getSyntacticDiagnostics(full),
				...this.service.getSemanticDiagnostics(full),
			].map((d) => {
				const at =
					d.file && d.start !== undefined
						? d.file.getLineAndCharacterOfPosition(d.start)
						: undefined;
				const line = at && at.line - first + 1;
				const where =
					line === undefined
						? ""
						: line >= 1 && line <= code.split("\n").length
							? `line ${line}: `
							: `in ${file}, line ${at!.line + 1}: `;
				return `${where}${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
			});
			if (errors.length) return errors;
			const after = this.typeAt(full, start, start + code.length);
			return after === before
				? []
				: [
						`its type changed, and the code that uses it relies on it: it was ${before}, now ${after}`,
					];
		} finally {
			this.set(full, undefined);
		}
	}
}
