// Text a user sees is written in a catalog (src/bot/framework/i18n.ts): an area's
// strings.<locale>.ts file. Outside those files this flags what would put words in the
// code instead:
//
// - markup`…`, md`…`, plain`…` and raw(…): text made in the code. Write the text in the
//   area's strings file and read it from ctx.t (or the catalog a definition is given).
// - userText, userPlain and userMarkdown with words written in the code: they are for
//   a user's or a server's own text, which isn't translated.
// - fixedText with letters in it: it is for what is the same in every language (an
//   emoji, a number, a symbol).
// - `as Plain`: only a catalog (defineCatalog, plain`…`) and the user* helpers make one.
// - the English-only helpers of src/lib (durationFormat, humanList, plural, ordinal,
//   auditReason, …): read them from t.framework.format instead.
//
// The framework's own building blocks (markup.ts, i18n.ts) are not checked. A framework
// file that composes markdown from text it was given (no words of its own) disables the
// rule on that line, saying why.

const MADE = new Set(["markup", "md", "plain", "raw"]);
const USER = new Set(["userText", "userPlain", "userMarkdown"]);
const LETTER = /\p{L}/u;

/** English-only helpers of src/lib, by module (the end of its path). */
const ENGLISH_HELPERS = new Map([
	[
		"lib/duration-format",
		new Set(["durationFormat", "speedrunTimeFormat", "uptimeFormat"]),
	],
	["lib/text", new Set(["humanList", "plural", "ordinal", "auditReason"])],
]);

/**
 * Whether a literal argument has words in it: a string with a letter, or a template
 * literal whose fixed parts have one.
 * @param {import("estree").Node} node
 */
function hasWords(node) {
	if (node.type === "Literal")
		return typeof node.value === "string" && LETTER.test(node.value);
	if (node.type === "TemplateLiteral")
		return node.quasis.some((q) => LETTER.test(q.value.cooked ?? ""));
	return false;
}

/** @param {import("estree").Node} node */
function hasLiteral(node) {
	return node.type === "Literal" || node.type === "TemplateLiteral";
}

/** @param {import("estree").Node} callee */
function nameOf(callee) {
	return callee.type === "Identifier" ? callee.name : undefined;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
	meta: {
		type: "problem",
		docs: {
			description:
				"user-visible text comes from a catalog (src/bot/framework/i18n.ts)",
		},
		messages: {
			made: "{{name}}`…` / {{name}}(…) makes text in the code: write it in the area's strings.en.ts and read it from the catalog.",
			user: "{{name}} is for a user's or a server's own text, not words in the code: write them in the area's strings.en.ts.",
			fixed: "fixedText is for text that is the same in every language (no letters): write words in the area's strings.en.ts.",
			cast: "Only a catalog makes a Plain: write the text in the area's strings.en.ts, or use userPlain for a user's own text.",
			english:
				"{{name}} writes English: use t.framework.format (src/bot/framework/strings.en.ts).",
		},
		schema: [],
	},
	create(context) {
		const file = context.filename.replace(/\\/g, "/");
		if (/\/strings\.[\w-]+\.ts$/.test(file)) return {};
		return {
			TaggedTemplateExpression(node) {
				const name = nameOf(node.tag);
				if (name && MADE.has(name))
					context.report({ node, messageId: "made", data: { name } });
			},
			CallExpression(node) {
				const name = nameOf(node.callee);
				if (!name) return;
				const [first] = node.arguments;
				if (MADE.has(name))
					context.report({ node, messageId: "made", data: { name } });
				else if (
					USER.has(name) &&
					first &&
					hasLiteral(first) &&
					hasWords(first)
				)
					context.report({ node, messageId: "user", data: { name } });
				else if (name === "fixedText" && first && hasWords(first))
					context.report({ node, messageId: "fixed" });
			},
			// the framework builds Text from parts it's given (splitting, prefixes); elsewhere a
			// new Text is markdown written in the code
			NewExpression(node) {
				if (
					nameOf(node.callee) === "Text" &&
					!file.includes("/src/bot/framework/")
				)
					context.report({
						node,
						messageId: "made",
						data: { name: "new Text" },
					});
			},
			TSAsExpression(node) {
				const type = node.typeAnnotation;
				if (
					type.type === "TSTypeReference" &&
					type.typeName.type === "Identifier" &&
					type.typeName.name === "Plain"
				)
					context.report({ node, messageId: "cast" });
			},
			ImportDeclaration(node) {
				const source = String(node.source.value);
				for (const [module, names] of ENGLISH_HELPERS) {
					if (!source.endsWith(module)) continue;
					for (const s of node.specifiers)
						if (
							s.type === "ImportSpecifier" &&
							s.imported.type === "Identifier" &&
							names.has(s.imported.name)
						)
							context.report({
								node: s,
								messageId: "english",
								data: { name: s.imported.name },
							});
				}
			},
		};
	},
};

export default { rules: { "no-unlocalized-text": rule } };
