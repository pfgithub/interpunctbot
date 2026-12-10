// Flat-config port of the old .eslintrc.js (same rules; style rules that
// moved out of typescript-eslint now come from @stylistic).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import stylistic from "@stylistic/eslint-plugin";
import local from "./eslint-rules/no-proto-key-lookup.mjs";

export default tseslint.config(
	{
		ignores: [
			"built/**",
			"node_modules/**",
			"docs/**",
			"migrations/**",
			"tests/**",
			"tools/**",
			"docgen/**",
		],
	},
	js.configs.recommended,
	...tseslint.configs.recommendedTypeChecked,
	{
		files: ["**/*.ts"],
		languageOptions: {
			parserOptions: {
				project: "./tsconfig.json",
				tsconfigRootDir: import.meta.dirname,
			},
		},
		plugins: { "@stylistic": stylistic, local },
		rules: {
			// should be removed but will take a while to fix
			"no-mixed-spaces-and-tabs": "off", // annoying to fix

			// loosening default rules
			"no-undef": "off",
			"@typescript-eslint/ban-ts-comment": "off",
			"@typescript-eslint/no-unused-vars": [
				"warn",
				{ args: "none", caughtErrors: "none" },
			],
			"@typescript-eslint/no-namespace": [
				"error",
				{ allowDeclarations: true },
			],
			"@typescript-eslint/no-non-null-assertion": "off",
			"no-constant-condition": ["warn", { checkLoops: false }],
			"@typescript-eslint/no-empty-function": "off",
			"no-empty-pattern": "off", // required in nr.globalCommand
			"no-empty": "off",
			"@typescript-eslint/no-var-requires": "off",
			"@typescript-eslint/no-require-imports": "off",

			// stricter linting rules:
			"@typescript-eslint/no-shadow": ["warn", { allow: ["state", "_"] }],
			eqeqeq: ["warn", "always", { null: "never" }],

			// style rules:
			"@stylistic/brace-style": [
				"warn",
				"1tbs",
				{ allowSingleLine: true },
			],
			"@stylistic/semi": [
				"warn",
				"always",
				{ omitLastInOneLineBlock: true },
			],
			"@stylistic/member-delimiter-style": [
				"warn",
				{
					multiline: { delimiter: "comma", requireLast: true },
					singleline: { delimiter: "comma", requireLast: false },
					overrides: {
						interface: {
							multiline: { delimiter: "semi", requireLast: true },
							singleline: {
								delimiter: "semi",
								requireLast: false,
							},
						},
					},
					multilineDetection: "last-member",
				},
			],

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
			"@typescript-eslint/no-unnecessary-type-assertion": "warn",
			"@typescript-eslint/no-redundant-type-constituents": "warn",
			// tagged templates are builder calls here (mb.description.tag`...`)
			"@typescript-eslint/no-unused-expressions": ["warn", { allowTaggedTemplates: true }],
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
);
