// Flags `obj[key]` reads where `obj` is a plain object used as a string-keyed
// dictionary and `key` is an arbitrary string. If the key comes from a user
// ("__proto__", "constructor", "toString", …) the read reaches Object.prototype.
// See src/lib/safekeys.ts.
//
// Not flagged: objects declared with a `nullProto()` / `Object.create(null)`
// initializer, keys read from an `id` / `*_id` / `*Id` (Discord snowflakes),
// string-literal-union keys, arrays, Maps and `any`.
//
// Fix the rest by using a Map, `ownGet(obj, key)` / `Object.hasOwn(obj, key)`,
// or, when the object is null-prototype some other way or the key can't come
// from a user, an `// eslint-disable-next-line local/no-proto-key-lookup -- <why>`.
//
// Needs type information (parserOptions.project / projectService).
import ts from "typescript";

/** @param {ts.Type} type */
function isStringKey(type) {
	if (type.isUnion()) return type.types.some(isStringKey);
	// a branded id (src/lib/snowflake.ts) is a Discord snowflake, digits only, as
	// isSnowflakeKey below; any other string & {…} is a string
	if (type.isIntersection())
		return !type.getProperty("__snowflake") && type.types.some(isStringKey);
	// `string` and template literal types like `${string}|${string}`;
	// string literal unions are a closed set of keys and fine
	return (
		(type.flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral)) !==
		0
	);
}

/**
 * A plain dictionary: has a string index signature and isn't an array, tuple,
 * Map or class instance. `any` is not flagged (nothing to go on).
 * @param {ts.TypeChecker} checker
 * @param {ts.Type} type
 */
function isPlainDictionary(checker, type) {
	if (type.isUnion() || type.isIntersection())
		return type.types.some((t) => isPlainDictionary(checker, t));
	if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
	if (checker.isArrayType(type) || checker.isTupleType(type)) return false;
	return checker.getIndexInfoOfType(type, ts.IndexKind.String) != null;
}

/** `nullProto(...)` or `Object.create(null)` */
function isNullProtoInit(expr) {
	while (
		expr &&
		(ts.isAsExpression(expr) ||
			ts.isParenthesizedExpression(expr) ||
			ts.isSatisfiesExpression(expr))
	)
		expr = expr.expression;
	if (!expr || !ts.isCallExpression(expr)) return false;
	const callee = expr.expression.getText();
	if (callee === "nullProto" || callee.endsWith(".nullProto")) return true;
	return (
		callee === "Object.create" &&
		expr.arguments.length === 1 &&
		expr.arguments[0].kind === ts.SyntaxKind.NullKeyword
	);
}

/**
 * The object is a variable or property declared with a null-prototype
 * initializer (`const x = nullProto()`, `export const y: T = Object.create(null)`).
 * @param {ts.TypeChecker} checker
 * @param {ts.Node} tsNode
 */
function isDeclaredNullProto(checker, tsNode) {
	let sym = checker.getSymbolAtLocation(
		ts.isPropertyAccessExpression(tsNode) ? tsNode.name : tsNode,
	);
	if (sym && sym.flags & ts.SymbolFlags.Alias)
		sym = checker.getAliasedSymbol(sym);
	const decl = sym?.valueDeclaration;
	if (!decl) return false;
	if (
		ts.isVariableDeclaration(decl) ||
		ts.isPropertyDeclaration(decl) ||
		ts.isPropertyAssignment(decl)
	) {
		return isNullProtoInit(decl.initializer);
	}
	return false;
}

/**
 * Discord snowflakes (`x.id`, `x.guild_id`, `x.channelId`, `target_id`) are
 * digit strings, never "__proto__"-style names.
 * @param {import("estree").Node} key
 */
function isSnowflakeKey(key) {
	const name =
		key.type === "MemberExpression" &&
		!key.computed &&
		"name" in key.property
			? key.property.name
			: key.type === "Identifier"
				? key.name
				: null;
	return name != null && /(^id$|_id$|[a-z]Id$)/.test(name);
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
	meta: {
		type: "problem",
		docs: {
			description:
				"disallow `obj[key]` reads with an arbitrary string key on plain objects",
		},
		messages: {
			protoKey:
				'`{{obj}}[…]` with an arbitrary string key can reach Object.prototype ("__proto__", "constructor", …). ' +
				"Use a Map, ownGet()/Object.hasOwn(), or a null-prototype object (nullProto()) and say so in a disable comment.",
		},
		schema: [],
	},
	create(context) {
		const services = context.sourceCode.parserServices;
		if (!services?.program || !services.esTreeNodeToTSNodeMap) {
			throw new Error(
				"local/no-proto-key-lookup needs type information (parserOptions.project)",
			);
		}
		const checker = services.program.getTypeChecker();
		const typeOf = (node) =>
			checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));

		return {
			MemberExpression(node) {
				if (!node.computed) return;
				const parent = node.parent;
				// plain writes and deletes don't read through the prototype
				if (
					parent.type === "AssignmentExpression" &&
					parent.operator === "=" &&
					parent.left === node
				)
					return;
				if (
					parent.type === "UnaryExpression" &&
					parent.operator === "delete"
				)
					return;
				if (isSnowflakeKey(node.property)) return;
				if (!isStringKey(typeOf(node.property))) return;
				if (!isPlainDictionary(checker, typeOf(node.object))) return;
				if (
					isDeclaredNullProto(
						checker,
						services.esTreeNodeToTSNodeMap.get(node.object),
					)
				)
					return;
				context.report({
					node,
					messageId: "protoKey",
					data: {
						obj: context.sourceCode
							.getText(node.object)
							.slice(0, 40),
					},
				});
			},
		};
	},
};

export default { rules: { "no-proto-key-lookup": rule } };
