// framework/design/check.ts checkDesign: a design from the editor, read as the parts the bot can
// show, or what to tell the member about the first thing that doesn't fit.

import { describe, expect, it } from "vitest";
import { checkDesign } from "../../../../src/bot/framework/design/check";
import { takeLinkRows } from "../../../../src/bot/framework/design/posted";
import { en } from "../../../../src/bot/catalogs";

const PIC =
	"https://cdn.discordapp.com/attachments/1/2/cat.png?ex=1&is=2&hm=3&x=4";
const text = (content: string) => ({ type: 10, content });
const link = (label: string) => ({
	type: 2,
	style: 5,
	url: "https://example.com",
	label,
});

describe("checkDesign", () => {
	it("reads every kind of part, clamps the accent, and cleans picture links", () => {
		expect(
			checkDesign(en, [
				{
					type: 17,
					accent_color: 0x1ffffff,
					spoiler: true,
					components: [
						text("hello"),
						{
							type: 9,
							components: [text("a"), text("b")],
							accessory: { type: 11, media: { url: PIC } },
						},
						{
							type: 9,
							components: [text("c")],
							accessory: {
								...link("go"),
								emoji: {
									id: "123",
									name: "wave",
									animated: true,
								},
							},
						},
						{
							type: 12,
							items: [
								{
									media: { url: PIC },
									description: "a cat",
									spoiler: true,
								},
							],
						},
						{ type: 14, divider: false, spacing: 2 },
						{ type: 1, components: [link("x"), link("y")] },
					],
				},
				{
					type: 1,
					components: [
						{
							type: 2,
							style: 2,
							label: "?",
							custom_id: "ipslot:ticket",
						},
					],
				},
			]),
		).toMatchInlineSnapshot(`
			[
			  {
			    "accent_color": 16777215,
			    "components": [
			      {
			        "content": "hello",
			        "type": 10,
			      },
			      {
			        "accessory": {
			          "media": {
			            "url": "https://cdn.discordapp.com/attachments/1/2/cat.png?x=4",
			          },
			          "type": 11,
			        },
			        "components": [
			          {
			            "content": "a",
			            "type": 10,
			          },
			          {
			            "content": "b",
			            "type": 10,
			          },
			        ],
			        "type": 9,
			      },
			      {
			        "accessory": {
			          "emoji": {
			            "animated": true,
			            "id": "123",
			            "name": "wave",
			          },
			          "label": "go",
			          "style": 5,
			          "type": 2,
			          "url": "https://example.com",
			        },
			        "components": [
			          {
			            "content": "c",
			            "type": 10,
			          },
			        ],
			        "type": 9,
			      },
			      {
			        "items": [
			          {
			            "description": "a cat",
			            "media": {
			              "url": "https://cdn.discordapp.com/attachments/1/2/cat.png?x=4",
			            },
			            "spoiler": true,
			          },
			        ],
			        "type": 12,
			      },
			      {
			        "divider": false,
			        "spacing": 2,
			        "type": 14,
			      },
			      {
			        "components": [
			          {
			            "label": "x",
			            "style": 5,
			            "type": 2,
			            "url": "https://example.com",
			          },
			          {
			            "label": "y",
			            "style": 5,
			            "type": 2,
			            "url": "https://example.com",
			          },
			        ],
			        "type": 1,
			      },
			    ],
			    "spoiler": true,
			    "type": 17,
			  },
			  {
			    "components": [
			      {
			        "custom_id": "ipslot:ticket",
			        "label": "Close and Claim",
			        "style": 2,
			        "type": 2,
			      },
			    ],
			    "type": 1,
			  },
			]
		`);
	});

	it.each<[string, unknown]>([
		["nothing", []],
		["not a list", { type: 10 }],
		["a box in a box", [{ type: 17, components: [{ type: 17 }] }]],
		["an unknown part", [{ type: 99 }]],
		["no text or pictures", [{ type: 14 }]],
		[
			"a section without text",
			[{ type: 9, components: [], accessory: link("a") }],
		],
		[
			"a section with something else",
			[{ type: 9, components: [{ type: 14 }], accessory: link("a") }],
		],
		[
			"a picture from elsewhere",
			[
				{
					type: 12,
					items: [{ media: { url: "https://example.com/a.png" } }],
				},
			],
		],
		["a picture with no address", [{ type: 12, items: [{ media: {} }] }]],
		["an empty gallery", [{ type: 12, items: [] }]],
		[
			"a button that isn't a link",
			[
				{
					type: 1,
					components: [
						{ type: 2, style: 1, label: "a", custom_id: "x" },
					],
				},
			],
		],
		[
			"a link without a label",
			[
				{
					type: 1,
					components: [
						{ type: 2, style: 5, url: "https://example.com" },
					],
				},
			],
		],
		["an empty row", [{ type: 1, components: [] }]],
		[
			"a bot block this version doesn't know",
			[
				{
					type: 1,
					components: [
						{ type: 2, style: 2, custom_id: "ipslot:nope" },
					],
				},
			],
		],
		["too many parts", Array.from({ length: 41 }, () => ({ type: 14 }))],
		["too much text", [text("a".repeat(2001)), text("b".repeat(2000))]],
	])("refuses %s", (_, design) => {
		expect(checkDesign(en, design)).toMatchSnapshot();
	});
});

describe("takeLinkRows", () => {
	it("a link button's custom emoji keeps its name and animation", () => {
		const { design, links } = takeLinkRows([
			{ type: 10, content: "hi" },
			{
				type: 1,
				components: [
					{
						type: 2,
						style: 5,
						label: "Site",
						url: "https://example.com",
						emoji: { id: "123", name: "wave", animated: true },
					},
					{
						type: 2,
						style: 5,
						label: "Docs",
						url: "https://example.org",
						emoji: { name: "📘" },
					},
				],
			},
		]);
		expect(design).toEqual([{ type: 10, content: "hi" }]);
		expect(links).toEqual([
			{
				label: "Site",
				emoji: "<a:wave:123>",
				url: "https://example.com",
			},
			{ label: "Docs", emoji: "📘", url: "https://example.org" },
		]);
	});
});
