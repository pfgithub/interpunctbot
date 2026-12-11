// Flat config. Formatting is prettier's job (npm run format:check), so no style rules here.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import local from "./eslint-rules/no-proto-key-lookup.mjs";

export default tseslint.config(
	{
		ignores: [
			"built/**",
			"node_modules/**",
			"migrations/**",
			// deliberately breaks local/no-proto-key-lookup (tests/unit/eslint-proto-key.test.ts)
			"tests/fixtures/**",
		],
	},
	js.configs.recommended,
	...tseslint.configs.recommendedTypeChecked,
	{
		files: ["**/*.ts"],
		languageOptions: {
			parserOptions: {
				// the bot, the tests, the tools and the demo each have their own tsconfig
				project: [
					"./tsconfig.json",
					"./tests/tsconfig.json",
					"./tools/coverage-report/tsconfig.json",
					"./demo/tsconfig.json",
				],
				tsconfigRootDir: import.meta.dirname,
			},
		},
		plugins: { local },
		rules: {
			// TypeScript checks names itself
			"no-undef": "off",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					args: "none",
					caughtErrors: "none",
					ignoreRestSiblings: true,
				},
			],
			"@typescript-eslint/no-namespace": [
				"error",
				{ allowDeclarations: true },
			],
			"no-constant-condition": ["error", { checkLoops: false }],
			"@typescript-eslint/no-shadow": [
				"error",
				{ allow: ["state", "_"] },
			],
			eqeqeq: ["error", "always", { null: "never" }],
			"@typescript-eslint/no-floating-promises": "error",
			// obj[userKey] on plain objects reaches Object.prototype (see the rule file)
			"local/no-proto-key-lookup": "error",
			"@typescript-eslint/no-unnecessary-type-assertion": "error",
			"@typescript-eslint/no-redundant-type-constituents": "error",
			// tagged templates are builder calls here (mb.description.tag`...`)
			"@typescript-eslint/no-unused-expressions": [
				"error",
				{ allowTaggedTemplates: true },
			],
			"@typescript-eslint/no-unsafe-enum-comparison": "error",
			"@typescript-eslint/prefer-promise-reject-errors": "error",
			"no-useless-assignment": "error",
			"preserve-caught-error": "error",
			"no-constant-binary-expression": "error",
			"no-unsafe-finally": "error",
			"prefer-const": "error",
			"@typescript-eslint/no-deprecated": "error",
			"@typescript-eslint/use-unknown-in-catch-callback-variable":
				"error",
			// only the half that changes behaviour: `return promise` inside try/catch
			// skips the catch; elsewhere `return await` or not is taste
			"@typescript-eslint/return-await": [
				"error",
				"error-handling-correctness-only",
			],

			// with noUncheckedIndexedAccess, a `!` marks an invariant and says why in a
			// comment; banning it would only move that comment into a disable directive
			"@typescript-eslint/no-non-null-assertion": "off",
			// no-op callbacks (`() => {}`) are deliberate: ignoring a result, a default handler
			"@typescript-eslint/no-empty-function": "off",
			// async functions without await implement async interfaces (handlers, stores)
			"@typescript-eslint/require-await": "off",
			// .match and .exec read the same here; no bug either way
			"@typescript-eslint/prefer-regexp-exec": "off",
		},
		linterOptions: { reportUnusedDisableDirectives: "error" },
	},
	{
		// the fake Discord's REST bodies, the payloads tests read back and the demo's flow
		// steps are loosely typed JSON (`any`); typing them is a task of its own
		files: ["tests/**", "demo/**"],
		rules: {
			"@typescript-eslint/no-explicit-any": "off",
			"@typescript-eslint/no-unsafe-assignment": "off",
			"@typescript-eslint/no-unsafe-member-access": "off",
			"@typescript-eslint/no-unsafe-call": "off",
			"@typescript-eslint/no-unsafe-return": "off",
			"@typescript-eslint/no-unsafe-argument": "off",
		},
	},
	{
		// expected Discord output contains zero-width spaces (in snapshots and regexes)
		files: ["tests/**"],
		rules: {
			"no-irregular-whitespace": [
				"error",
				{ skipTemplates: true, skipRegExps: true },
			],
		},
	},
	{
		// plain CommonJS (the test harness's node -r preloads): no type information
		files: ["**/*.cjs"],
		...tseslint.configs.disableTypeChecked,
		languageOptions: { sourceType: "commonjs" },
		rules: {
			...tseslint.configs.disableTypeChecked.rules,
			"no-undef": "off",
			"@typescript-eslint/no-require-imports": "off",
		},
	},
);
