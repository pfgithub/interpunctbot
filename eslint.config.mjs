// Flat config. Formatting is prettier's job (npm run format:check), so no style rules here.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import protoKeyLookup from "./eslint-rules/no-proto-key-lookup.mjs";
import unlocalizedText from "./eslint-rules/no-unlocalized-text.mjs";

const local = {
	rules: { ...protoKeyLookup.rules, ...unlocalizedText.rules },
};

/**
 * The code whose text is all in catalogs (local/no-unlocalized-text); while the features
 * move to theirs, each adds its folder (plans/i18n-migration.md).
 */
const LOCALIZED = [
	"src/bot/catalogs.ts",
	"src/bot/*.ts",
	"src/bot/features/autoban/**",
	"src/bot/features/autodelete/**",
	"src/bot/features/channels/**",
	"src/bot/features/custom-commands/**",
	"src/bot/features/debug/**",
	"src/bot/features/emoji/**",
	"src/bot/features/fun/**",
	"src/bot/features/games/**",
	"src/bot/features/help/**",
	"src/bot/features/logging/**",
	"src/bot/features/msgtools/**",
	"src/bot/features/panels/**",
	"src/bot/features/pinbottom/**",
	"src/bot/features/quickrank/**",
	"src/bot/features/settings/**",
	"src/bot/features/speedrun/**",
	"src/bot/features/styles/**",
	"src/bot/features/tickets/**",
	"src/bot/features/welcome/**",
	"src/bot/framework/**",
	"src/bot/interactions/**",
	"src/bot/site/**",
];

export default tseslint.config(
	{
		ignores: [
			"built/**",
			"node_modules/**",
			"website/dist/**",
			// the website's copy of the editor, built by scripts/build-editor.mjs
			"website/public/editor/**",
			"website/.astro/**",
			"website/node_modules/**",
			".claude/worktrees/**",
			// deliberately breaks local/no-proto-key-lookup (tests/unit/eslint-rules/no-proto-key-lookup.test.ts)
			"tests/fixtures/proto-key-lookup.ts",
		],
	},
	js.configs.recommended,
	...tseslint.configs.strictTypeChecked,
	{
		files: ["**/*.ts", "**/*.tsx", "**/*.mts"],
		ignores: ["website/**"],
		languageOptions: {
			parserOptions: {
				// the bot, the tests, the fake Discord, the scripts and the demo each have their own tsconfig
				project: [
					"./tsconfig.json",
					"./tests/tsconfig.json",
					"./sim/tsconfig.json",
					"./scripts/tsconfig.json",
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

			// strictTypeChecked's options ban numbers and booleans in "x" + n and `${n}`:
			// taste here, so the rules' default options instead
			"@typescript-eslint/restrict-plus-operands": [
				"error",
				{
					allowAny: true,
					allowBoolean: true,
					allowNullish: true,
					allowNumberAndString: true,
					allowRegExp: true,
				},
			],
			"@typescript-eslint/restrict-template-expressions": [
				"error",
				{
					allowAny: true,
					allowBoolean: true,
					allowNullish: true,
					allowNumber: true,
					allowRegExp: true,
				},
			],
			// its hits are defensive checks on data from Discord, the database and other
			// processes, whose types can be wrong, and exhaustive else-ifs: no dead code to remove
			"@typescript-eslint/no-unnecessary-condition": "off",
			// numbers from Discord's payloads go into discord-api-types' enum fields
			"@typescript-eslint/no-unsafe-enum-assignment": "off",
			// stored settings are JSON objects; a key is deleted by name to edit them
			"@typescript-eslint/no-dynamic-delete": "off",
			// [...text] splits into code points on purpose (text toys, game boards); graphemes
			// would change the output
			"@typescript-eslint/no-misused-spread": "off",
			// style only: prettier and review own it
			"@typescript-eslint/no-confusing-void-expression": "off",
			"@typescript-eslint/no-unnecessary-type-parameters": "off",
			"@typescript-eslint/no-unnecessary-type-conversion": "off",
			"@typescript-eslint/no-unnecessary-template-expression": "off",
			"@typescript-eslint/no-unnecessary-type-arguments": "off",
			"@typescript-eslint/no-meaningless-void-operator": "off",
		},
		linterOptions: { reportUnusedDisableDirectives: "error" },
	},
	{
		// user-visible text comes from catalogs (src/bot/framework/i18n.ts)
		files: LOCALIZED,
		// the building blocks text is made with
		ignores: ["src/bot/framework/markup.ts", "src/bot/framework/i18n.ts"],
		rules: { "local/no-unlocalized-text": "error" },
	},
	{
		// environment variables are read in one place, src/env.ts
		files: ["src/**/*.ts"],
		ignores: ["src/env.ts"],
		rules: {
			"no-restricted-properties": [
				"error",
				{
					object: "process",
					property: "env",
					message: "Read environment variables through src/env.ts.",
				},
			],
		},
	},
	{
		// REST goes through src/transport/discord-rest.ts, by route; @discordjs/core still hands
		// its event handlers an `api` that would bypass the route table
		files: ["src/**/*.ts"],
		rules: {
			"no-restricted-syntax": [
				"error",
				{
					selector:
						'CallExpression[callee.property.name="on"] > :function > ObjectPattern > Property[key.name="api"]',
					message:
						"Call Discord through DiscordRest (src/transport/discord-rest.ts), by route.",
				},
			],
		},
	},
	{
		// the bodies the bot sends the fake Discord, which tests read back, are loosely
		// typed JSON on purpose (`SentJson`, sim/fake-discord/protocol.ts); the flows aren't
		files: ["tests/**", "sim/**"],
		ignores: ["sim/flow/**"],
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
		// Long or branchy functions (plans/unclean.md More #3), at limits today's code meets:
		// lower them as functions are split. Not tests (a describe block is a list of tests).
		// The website generator and the bot's own files have longer ones still; they join once
		// those are split. discord-facade.ts is one object of ctx.discord's methods, each a
		// few lines, over the REST client they share.
		files: [
			"src/**/*.ts",
			"demo/**/*.ts",
			"demo/**/*.tsx",
			"sim/flow/**/*.ts",
		],
		ignores: [
			"src/bot/framework/discord-facade.ts",
			"src/bot/site/**",
			"src/bot/*.ts",
		],
		rules: {
			"max-lines-per-function": [
				"error",
				{ max: 150, skipBlankLines: true, skipComments: true },
			],
			complexity: ["error", 30],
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
		// plain JavaScript (the harness's node -r preloads, the migrations, the eslint rule,
		// the scripts): eslint's rules without type information; tsconfig.js.json type-checks
		// them. The website's own config and TypeScript are astro's (`astro check` in its build).
		files: ["**/*.cjs", "**/*.js", "**/*.mjs", "website/**/*.ts"],
		...tseslint.configs.disableTypeChecked,
		rules: {
			...tseslint.configs.disableTypeChecked.rules,
			"no-undef": "off",
			"@typescript-eslint/no-unused-vars": [
				"error",
				{
					args: "none",
					caughtErrors: "none",
					ignoreRestSiblings: true,
				},
			],
		},
	},
	{
		// CommonJS: the preloads (.cjs) and the knex migrations
		files: ["**/*.cjs", "migrations/*.js"],
		languageOptions: { sourceType: "commonjs" },
		rules: { "@typescript-eslint/no-require-imports": "off" },
	},
);
