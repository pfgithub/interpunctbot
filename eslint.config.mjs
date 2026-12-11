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
			// loosening default rules
			"no-undef": "off",
			"@typescript-eslint/ban-ts-comment": "off",
			"@typescript-eslint/no-unused-vars": [
				"warn",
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
			"@typescript-eslint/no-non-null-assertion": "off",
			"no-constant-condition": ["warn", { checkLoops: false }],
			"@typescript-eslint/no-empty-function": "off",
			"no-empty": "off",
			"@typescript-eslint/no-var-requires": "off",
			"@typescript-eslint/no-require-imports": "off",

			// stricter linting rules:
			"@typescript-eslint/no-shadow": ["warn", { allow: ["state", "_"] }],
			eqeqeq: ["warn", "always", { null: "never" }],

			// looser type-checked rules:
			"@typescript-eslint/restrict-plus-operands": "off", // "" + number is used frequently
			"@typescript-eslint/require-await": "off",
			"@typescript-eslint/prefer-regexp-exec": "off", // imo more confusing
			"@typescript-eslint/no-unsafe-assignment": "off", // too much to fix
			"@typescript-eslint/no-explicit-any": "off",
			"@typescript-eslint/no-unsafe-member-access": "off", // required for 'any' usage
			"@typescript-eslint/no-unsafe-call": "off", // required for 'any' usage
			"@typescript-eslint/no-unsafe-return": "off", // required for 'any' usage
			"@typescript-eslint/no-unsafe-argument": "off", // new since v4; required for 'any' usage

			// stricter linting rules:
			"@typescript-eslint/no-floating-promises": "warn",
			// obj[userKey] on plain objects reaches Object.prototype (see the rule file)
			"local/no-proto-key-lookup": "warn",

			// rules added since eslint 7 / typescript-eslint 4 that the code
			// base hasn't been cleaned up for yet: warn, fix gradually
			// off while noUncheckedIndexedAccess is fixed folder by folder: the `!` those
			// fixes add are "unnecessary" until the flag is on
			"@typescript-eslint/no-unnecessary-type-assertion": "off",
			"@typescript-eslint/no-redundant-type-constituents": "warn",
			// tagged templates are builder calls here (mb.description.tag`...`)
			"@typescript-eslint/no-unused-expressions": [
				"warn",
				{ allowTaggedTemplates: true },
			],
			"@typescript-eslint/no-unsafe-enum-comparison": "warn",
			"@typescript-eslint/prefer-promise-reject-errors": "warn",
			"no-useless-assignment": "warn",
			"preserve-caught-error": "warn",
			"no-constant-binary-expression": "warn",
			"no-unsafe-finally": "warn",
			"prefer-const": "warn",
		},
		linterOptions: { reportUnusedDisableDirectives: "off" },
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
