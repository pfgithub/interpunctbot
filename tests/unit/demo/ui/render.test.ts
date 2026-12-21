// The demo UI's drawing (demo/ui/markdown.ts, demo/ui/render.ts): Discord's markdown,
// messages, every component the bot can send, and modals with every input the framework supports.
// They return HTML strings, so they are checked without a browser.

import { describe, expect, it } from "vitest";
import {
	FLAG,
	type Component,
	type ViewMessage,
} from "../../../../sim/flow/view";
import { viewMessage } from "../../helpers/view-message";
import {
	emojiUrl,
	escapeHtml,
	inline,
	isJumbo,
	renderMarkdown,
} from "../../../../demo/ui/markdown";
import {
	discordFile,
	setPictureLinks,
	renderComponents,
	renderEmbed,
	renderMessage,
	renderMessages,
	renderModal,
	renderPoll,
	type RenderContext,
} from "../../../../demo/ui/render";

const ctx: RenderContext = {
	me: "100000000000000001",
	now: Date.UTC(2026, 0, 1),
	names: {
		"100000000000000001": { kind: "user", name: "member" },
		"100000000000000002": { kind: "channel", name: "general" },
		"100000000000000003": { kind: "role", name: "Admin" },
		"100000000000000004": { kind: "user", name: "owner" },
	},
};
const md = (s: string) => renderMarkdown(s, ctx);

const message = (over: Partial<ViewMessage> = {}) =>
	viewMessage({
		id: "m1",
		channelId: "100000000000000002",
		timestamp: "2026-01-01T12:00:00.000Z",
		...over,
	});

describe("emoji pictures", () => {
	it("the bot's own emojis come from the repo, others from Discord's CDN", () => {
		expect(emojiUrl("0", { name: "rules" })).toBe("/emojis/rules.png");
		expect(emojiUrl("0", { animated: true, name: "spin" })).toBe(
			"/emojis/spin.gif",
		);
		expect(emojiUrl("123")).toBe(
			"https://cdn.discordapp.com/emojis/123.webp?size=48",
		);
		expect(emojiUrl("123", { animated: true })).toBe(
			"https://cdn.discordapp.com/emojis/123.gif?size=48",
		);
		// id 0 without a name: the CDN
		expect(emojiUrl("0")).toBe(
			"https://cdn.discordapp.com/emojis/0.webp?size=48",
		);
	});
});

describe("markdown", () => {
	it("@everyone and @here look like mentions", () => {
		expect(md("Everyone: @everyone · @here")).toBe(
			'Everyone: <span class="mention">@everyone</span> · <span class="mention">@here</span>',
		);
	});

	it("emoji-only text is jumbo, like Discord's", () => {
		expect(isJumbo("🎉🪨📄✂️")).toBe(true);
		expect(isJumbo("<:success:1> <a:loading:2> 👋🏽 🇳🇿 1️⃣")).toBe(true);
		expect(isJumbo("👨‍💻")).toBe(true);
		expect(isJumbo("hi 🎉")).toBe(false);
		expect(isJumbo("")).toBe(false);
		expect(isJumbo("123")).toBe(false);
		expect(isJumbo("🎉".repeat(31))).toBe(false);
	});

	it("escapes HTML", () => {
		expect(escapeHtml(`<a href="x">'&`)).toBe(
			"&lt;a href=&quot;x&quot;&gt;&#39;&amp;",
		);
		expect(md("<script>alert(1)</script>")).toBe(
			"&lt;script&gt;alert(1)&lt;/script&gt;",
		);
	});

	it("inline styles, nested", () => {
		expect(inline("**bold *and italic***", ctx)).toBe(
			"<strong>bold <em>and italic</em></strong>",
		);
		expect(inline("__under__ ~~gone~~ ||secret|| _it_", ctx)).toBe(
			'<u>under</u> <s>gone</s> <span class="spoiler" data-act="spoiler">secret</span> <em>it</em>',
		);
		expect(inline("snake_case_name stays", ctx)).toBe(
			"snake_case_name stays",
		);
		expect(inline("\\*not italic\\*", ctx)).toBe("*not italic*");
		expect(inline("`**code**` and ``a`b``", ctx)).toBe(
			"<code>**code**</code> and <code>a`b</code>",
		);
	});

	it("mentions, channels, roles, custom emoji, timestamps, commands", () => {
		expect(
			inline(
				"<@100000000000000001> <@!100000000000000004> <@&100000000000000003> <#100000000000000002> <@5>",
				ctx,
			),
		).toBe(
			'<span class="mention me">@member</span> <span class="mention">@owner</span> <span class="mention role">@Admin</span> <span class="mention channel-mention" data-channel="100000000000000002"><svg class="channel-icon" width="16" height="16" viewBox="0 0 24 24" aria-label="#"><path fill="currentColor" fill-rule="evenodd" d="M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z" clip-rule="evenodd"/></svg>general</span> <span class="mention">@unknown-user</span>',
		);
		expect(inline("<:r:123> <a:spin:456>", ctx)).toBe(
			'<img class="emoji" src="https://cdn.discordapp.com/emojis/123.webp?size=48" alt=":r:" title=":r:"> <img class="emoji" src="https://cdn.discordapp.com/emojis/456.gif?size=48" alt=":spin:" title=":spin:">',
		);
		const in5 = Math.floor(ctx.now! / 1000) + 300;
		expect(inline(`<t:${in5}:R>`, ctx)).toBe(
			'<span class="timestamp">in 5 minutes</span>',
		);
		expect(inline("</ticket set:1>", ctx)).toBe(
			'<span class="mention">/ticket set</span>',
		);
	});

	it("links: masked, angle-bracketed, bare", () => {
		expect(
			inline(
				"[the **site**](https://interpunct.info) <https://a.b/c> https://x.y/z.",
				ctx,
			),
		).toBe(
			'<a href="https://interpunct.info" target="_blank" rel="noreferrer">the <strong>site</strong></a> <a href="https://a.b/c" target="_blank" rel="noreferrer">https://a.b/c</a> <a href="https://x.y/z" target="_blank" rel="noreferrer">https://x.y/z</a>.',
		);
	});

	it("blocks: code, quotes, headers, subtext, lists", () => {
		expect(md("a\n```js\nlet x = 1 < 2;\n```\nb")).toBe(
			'a<pre class="codeblock"><code>let x = 1 &lt; 2;</code></pre>b',
		);
		expect(md("> quoted\n> more\nafter")).toBe(
			"<blockquote>quoted<br>more</blockquote>after",
		);
		expect(md(">>> all\nof this")).toBe(
			"<blockquote>all<br>of this</blockquote>",
		);
		expect(md("# Big\n## Mid\n### Small\n-# tiny")).toBe(
			'<h1>Big</h1><h2>Mid</h2><h3>Small</h3><div class="subtext">tiny</div>',
		);
		expect(md("- one\n- **two**\n1. first")).toBe(
			"<ul><li>one</li><li><strong>two</strong></li><li>first</li></ul>",
		);
		expect(md("1. a\n2. b")).toBe("<ol><li>a</li><li>b</li></ol>");
		// an indented item is in a list inside the one before it
		expect(md("1. a:\n   - x\n   - y\n2. b")).toBe(
			"<ol><li>a:<ul><li>x</li><li>y</li></ul></li><li>b</li></ol>",
		);
	});
});

describe("messages", () => {
	it("a bot message: APP tag, content, edited", () => {
		const html = renderMessage(
			message({
				content: "hi <@100000000000000001>",
				edited: true,
				pings: { users: ["100000000000000001"], everyone: false },
			}),
			ctx,
		);
		expect(html).toContain('<span class="app-tag">APP</span>');
		expect(html).toContain('class="msg mentioned"');
		expect(html).toContain('<span class="edited">(edited)</span>');
	});

	it("an edited message without content: (edited) alone, not while thinking", () => {
		expect(renderMessage(message({ edited: true }), ctx)).toContain(
			'<span class="edited">(edited)</span>',
		);
		const thinking = renderMessage(
			message({ edited: true, flags: FLAG.LOADING }),
			ctx,
		);
		expect(thinking).toContain("is thinking");
		expect(thinking).not.toContain("(edited)");
		expect(renderMessage(message(), ctx)).not.toContain("(edited)");
	});

	it("an ephemeral reply to a command, and a deferred one thinking", () => {
		const html = renderMessage(
			message({
				ephemeralFor: ctx.me,
				interaction: { user: "member", name: "ticket" },
				content: "only you",
			}),
			ctx,
		);
		expect(html).toMatch(
			/<span class="reply-name">member<\/span><span class="reply-used">used<\/span><span class="cmd"><svg[^]*<\/svg>ticket<\/span>/,
		);
		expect(html).toContain("Only you can see this");
		expect(html).toContain('data-act="hide" data-msg="m1"');
		// no reactions or message commands on an ephemeral message, as on Discord
		expect(html).not.toContain('data-act="add-reaction"');
		expect(html).not.toContain('data-act="more"');
		expect(renderMessage(message({}), ctx)).toContain(
			'data-act="add-reaction" data-msg="m1"',
		);
		expect(renderMessage(message({ flags: FLAG.LOADING }), ctx)).toContain(
			"inter·punct is thinking",
		);
	});

	it("reactions, attachments, embeds, polls", () => {
		const html = renderMessage(
			message({
				reactions: [
					{ emoji: "👍", count: 2, users: ["member", "owner"] },
				],
				attachments: [
					{ id: "1", filename: "log.txt", url: "u", size: 12 },
				],
			}),
			ctx,
		);
		expect(html).toContain(
			'class="reaction mine" data-act="react" data-msg="m1" data-emoji="👍"',
		);
		expect(html).toContain('<div class="file-name">log.txt</div>');
		const embed = renderEmbed(
			{
				title: "Card",
				url: "https://x.y",
				description: "**desc**",
				color: 0xff0000,
				fields: [{ name: "a", value: "b", inline: true }],
				footer: { text: "foot" },
				author: { name: "auth" },
			},
			ctx,
		);
		expect(embed).toContain("border-left-color:#ff0000");
		expect(embed).toContain('<div class="embed-author">auth</div>');
		expect(embed).toContain('<a href="https://x.y"');
		expect(embed).toContain("<strong>desc</strong>");
		expect(embed).toContain('class="embed-field inline"');
		expect(embed).toContain('<div class="embed-footer">foot</div>');
		const poll = renderPoll(
			{
				question: { text: "Lunch?" },
				answers: [
					{ poll_media: { text: "Pizza", emoji: { name: "🍕" } } },
				],
				allow_multiselect: true,
				duration: 24,
			},
			ctx,
		);
		expect(poll).toContain("Lunch?");
		expect(poll).toContain("🍕<span>Pizza</span>");
		expect(poll).toContain("Select one or more answers");
		expect(poll).toContain("24h left");
	});

	it("a reply: the replied message's author and text above it, never grouped", () => {
		const a = message({ id: "a", content: "one" });
		const b = message({
			id: "b",
			content: "two",
			type: 19,
			reply: {
				author: "owner",
				bot: false,
				content: "**hi**\nthere",
				ping: true,
			},
		});
		const html = renderMessages([a, b], ctx);
		expect(html).not.toContain("grouped");
		expect(html).toContain(
			'<span class="reply-name">@owner</span><span class="reply-preview"><strong>hi</strong> there</span>',
		);
		const gone = renderMessage(
			message({ type: 19, reply: { deleted: true } }),
			ctx,
		);
		expect(gone).toContain("Original message was deleted");
	});

	it("only a real ping marks the message as mentioning you", () => {
		const me = `<@${ctx.me}>`;
		expect(renderMessage(message({ content: me }), ctx)).not.toContain(
			"mentioned",
		);
		expect(
			renderMessage(
				message({
					content: me,
					pings: { users: [ctx.me], everyone: false },
				}),
				ctx,
			),
		).toContain('class="msg mentioned"');
		expect(
			renderMessage(
				message({ pings: { users: [], everyone: true } }),
				ctx,
			),
		).toContain('class="msg mentioned"');
	});

	it("a command's answer: who used which command", () => {
		const html = renderMessage(
			message({ interaction: { user: "owner", name: "panel send" } }),
			ctx,
		);
		expect(html).toContain('<span class="reply-name">owner</span>');
		expect(html).toMatch(
			/<span class="cmd"><svg[^]*<\/svg>panel send<\/span>/,
		);
	});

	it("groups a run of messages by the same author", () => {
		const a = message({ id: "a", content: "one" });
		const b = message({ id: "b", content: "two" });
		const html = renderMessages([a, b], ctx);
		expect(html.match(/class="msg grouped"/g)).toHaveLength(1);
		expect(renderMessages([a, b], ctx, new Set(["a"]))).not.toContain(
			"one",
		);
	});
});

describe("components", () => {
	const draw = (components: Component[]) =>
		renderComponents(components, message({ components }), ctx);

	it("buttons: styles, emoji, disabled, links; positions for click steps", () => {
		const html = draw([
			{
				type: 1,
				components: [
					{ type: 2, style: 1, label: "Join", custom_id: "j" },
					{
						type: 2,
						style: 4,
						label: "Close",
						custom_id: "c",
						emoji: { name: "🗑️" },
						disabled: true,
					},
					{ type: 2, style: 5, label: "Site", url: "https://x.y" },
					{
						type: 2,
						style: 2,
						custom_id: "r",
						emoji: { id: "5", name: "rules" },
					},
				],
			},
		]);
		expect(html).toContain(
			'<button class="btn btn-primary" data-act="click" data-msg="m1" data-index="1"><span>Join</span></button>',
		);
		expect(html).toContain('class="btn btn-danger"');
		expect(html).toContain('data-index="2" disabled>🗑️<span>Close</span>');
		expect(html).toContain(
			'<a class="btn btn-link" href="https://x.y" target="_blank"',
		);
		expect(html).toContain('data-index="4"><img class="emoji"');
	});

	it("every select kind, with placeholders and defaults", () => {
		const html = draw([
			{
				type: 1,
				components: [
					{
						type: 3,
						custom_id: "s",
						placeholder: "Pick",
						options: [
							{ label: "A", value: "a", default: true },
							{ label: "B", value: "b" },
						],
					},
				],
			},
			...[5, 6, 7, 8].map((type) => ({
				type: 1,
				components: [{ type, custom_id: `t${type}` }],
			})),
			{
				type: 1,
				components: [
					{
						type: 6,
						custom_id: "roles",
						default_values: [
							{ id: "100000000000000003", type: "role" },
						],
					},
				],
			},
		]);
		expect(html).toContain(
			'data-custom-id="s" data-kind="string"><span>A</span>',
		);
		for (const [type, kind] of [
			[5, "user"],
			[6, "role"],
			[7, "mentionable"],
			[8, "channel"],
		])
			expect(html).toContain(
				`data-custom-id="t${type}" data-kind="${kind}"><span><span class="placeholder">Make a selection</span>`,
			);
		expect(html).toContain(
			'data-custom-id="roles" data-kind="role"><span>@Admin</span>',
		);
	});

	it("components v2: container, section, text, thumbnail, gallery, file, separator", () => {
		const html = draw([
			{
				type: 17,
				accent_color: 0x5865f2,
				components: [
					{ type: 10, content: "## Title" },
					{
						type: 9,
						components: [{ type: 10, content: "with a button" }],
						accessory: { type: 2, label: "Back", custom_id: "b" },
					},
					{
						type: 9,
						components: [{ type: 10, content: "with a picture" }],
						accessory: {
							type: 11,
							media: { url: "https://x/t.png" },
						},
					},
					{
						type: 12,
						items: [
							{ media: { url: "https://x/1.png" } },
							{
								media: { url: "https://x/2.png" },
								spoiler: true,
							},
						],
					},
					{ type: 13, file: { url: "attachment://board.txt" } },
					{ type: 14, divider: true, spacing: 2 },
					{ type: 14, divider: false },
				],
			},
			{
				type: 1,
				components: [{ type: 2, label: "Form", custom_id: "f" }],
			},
		]);
		expect(html).toContain(
			'<div class="container accent" style="--accent:#5865f2">',
		);
		expect(html).toContain(
			'<div class="text-display"><h2>Title</h2></div>',
		);
		expect(html).toContain(
			'<div class="accessory"><button class="btn btn-secondary" data-act="click" data-msg="m1" data-index="1"><span>Back</span></button></div>',
		);
		expect(html).toContain('<img class="thumbnail" src="https://x/t.png"');
		expect(html).toContain('<div class="gallery n2">');
		expect(html).toContain(
			'<div class="gallery-item"><div class="spoiler-box" data-act="spoiler">',
		);
		expect(html).toContain('<div class="file-name">board.txt</div>');
		expect(html).toContain('<div class="separator divider large">');
		expect(html).toContain('<div class="separator">');
		// buttons are counted through the whole layout
		expect(html).toContain('data-index="2"><span>Form</span>');
	});

	it("components v2: collapsible and overflow menu", () => {
		const html = draw([
			{
				type: 24,
				items: [
					{
						label: "Open",
						description: "shown",
						expanded: true,
						components: [
							{
								type: 1,
								components: [
									{ type: 2, label: "Go", custom_id: "g" },
								],
							},
						],
					},
					{
						label: "Closed",
						components: [{ type: 10, content: "inside" }],
					},
				],
			},
			{
				type: 1,
				components: [
					{ type: 2, label: "Save", custom_id: "s" },
					{
						type: 25,
						groups: [
							{
								components: [
									{
										type: 26,
										label: "Rename",
										custom_id: "r",
									},
								],
							},
							{
								label: "Can't be undone",
								components: [
									{
										type: 26,
										label: "Remove",
										custom_id: "x",
										style: 2,
									},
									{
										type: 26,
										label: "Site",
										style: 3,
										url: "https://x",
									},
								],
							},
						],
					},
				],
			},
		]);
		expect(html).toContain(
			'<details class="collapsible-item" open><summary>',
		);
		expect(html).toContain(
			'<span class="collapsible-description">shown</span>',
		);
		expect(html).toContain('<details class="collapsible-item"><summary>');
		expect(html).toContain('data-act="toggle-menu"');
		expect(html).toContain(
			'<div class="menu-group-label">Can&#39;t be undone</div>',
		);
		// a collapsible's button and the menu's items are numbered with the row's buttons
		expect(html).toContain('data-index="1"><span>Go</span>');
		expect(html).toContain('data-index="2"><span>Save</span>');
		expect(html).toContain(
			'class="menu-item menu-default" data-act="click" data-msg="m1" data-index="3"',
		);
		expect(html).toContain(
			'class="menu-item menu-danger" data-act="click" data-msg="m1" data-index="4"',
		);
		expect(html).toContain('<a class="menu-item" href="https://x"');
	});

	it("an unknown component says so", () => {
		expect(draw([{ type: 99 }])).toContain("component type 99");
	});
});

describe("pictures posted in Discord", () => {
	const draw = (components: Component[]) =>
		renderComponents(components, message({ components }), ctx);
	const FILE = "https://cdn.discordapp.com/attachments/1/2/cat%20photo.png";
	// a signature that runs out in a day, and one that ran out in 2001
	const later = Math.floor(Date.now() / 1000 + 86_400).toString(16);
	const signed = `${FILE}?ex=${later}&is=0&hm=ab`;
	const gallery = (url: string): Component[] => [
		{ type: 12, items: [{ media: { url } }] },
	];

	it("reads a file's link: without its signature, and when that runs out", () => {
		expect(discordFile(signed)).toEqual({
			unsigned: FILE,
			expires: parseInt(later, 16) * 1000,
		});
		expect(discordFile(FILE)).toEqual({ unsigned: FILE });
		expect(discordFile("https://cdn.discordapp.com/emojis/1.png")).toBe(
			undefined,
		);
		expect(discordFile("https://example.com/attachments/1.png")).toBe(
			undefined,
		);
	});

	it("a link without its signature is a box naming the picture and saying it shows in Discord", () => {
		const html = draw(gallery(FILE));
		expect(html).not.toContain("<img");
		expect(html).toContain('class="gallery-img picture-note"');
		expect(html).toContain(
			'<span class="picture-note-name">cat photo.png</span>',
		);
		expect(html).toContain(
			escapeHtml(
				"Shows in Discord. A link without its signature doesn't show here. Paste a fresh Copy Media Link of it to see it here for a day.",
			),
		);
	});

	it("a signature that ran out is a box too", () => {
		const html = draw(gallery(`${FILE}?ex=3b9aca00&is=0&hm=ab`));
		expect(html).toContain(escapeHtml("This link's signature ran out"));
	});

	it("a signed link shows the picture, and says until when", () => {
		const html = draw(gallery(signed));
		expect(html).toContain(
			`<img class="gallery-img" src="${escapeHtml(signed)}"`,
		);
		expect(html).toContain("Shows here until");
	});

	it("an unsigned link shows with the signed link the page knows for it", () => {
		setPictureLinks((u) => (u === FILE ? signed : undefined));
		try {
			const html = draw([
				{
					type: 9,
					components: [{ type: 10, content: "hi" }],
					accessory: { type: 11, media: { url: FILE } },
				},
			]);
			expect(html).toContain(
				`<img class="thumbnail" src="${escapeHtml(signed)}"`,
			);
		} finally {
			setPictureLinks(() => undefined);
		}
	});

	it("other pictures are drawn as they are", () => {
		expect(draw(gallery("https://x/1.png"))).toContain(
			'<img class="gallery-img" src="https://x/1.png"',
		);
	});
});

describe("modals", () => {
	const entities = {
		users: ["owner", "member"],
		roles: ["Admin"],
		channels: ["general"],
	};
	const label = (l: string, component: Component, description?: string) => ({
		type: 18,
		label: l,
		...(description ? { description } : {}),
		component,
	});

	it("every input of a labelled modal, named by its label", () => {
		const html = renderModal(
			{
				title: "Panel",
				components: [
					{ type: 10, content: "Choose **what** the button gives." },
					label("Name", {
						type: 4,
						custom_id: "n",
						style: 1,
						value: "x",
					}),
					label(
						"Text",
						{ type: 4, custom_id: "t", style: 2, required: false },
						"optional",
					),
					label("Pick", {
						type: 3,
						custom_id: "p",
						options: [{ label: "One", value: "1" }],
					}),
					label("User", { type: 5, custom_id: "u" }),
					label("Roles", { type: 6, custom_id: "r", max_values: 3 }),
					label("Who", { type: 7, custom_id: "m" }),
					label("Where", { type: 8, custom_id: "c" }),
					label("Image", {
						type: 19,
						custom_id: "i",
						file_types: ["image"],
					}),
					label("Size", {
						type: 21,
						custom_id: "s",
						options: [
							{ label: "Big", value: "b", description: "large" },
							{ label: "Small", value: "s" },
						],
					}),
					label("Tags", {
						type: 22,
						custom_id: "g",
						options: [{ label: "A", value: "a", default: true }],
					}),
					label("Agree", { type: 23, custom_id: "a", value: true }),
					label("Color", {
						type: 28,
						custom_id: "k",
						default: 0x5865f2,
					}),
				],
			},
			entities,
			ctx,
		);
		expect(html).toContain('<div class="modal-title">Panel</div>');
		expect(html).toContain(
			"Choose <strong>what</strong> the button gives.",
		);
		expect(html).toContain(
			'<input name="Name" data-type="4" required type="text" value="x"',
		);
		expect(html).toContain('<textarea name="Text" data-type="4" rows="4"');
		expect(html).toContain('<div class="field-description">optional</div>');
		expect(html).toContain(
			'<select name="Pick" data-type="3" required><option value=""></option><option value="One">One</option></select>',
		);
		expect(html).toContain(
			'<select name="User" data-type="5" required><option value=""></option><option value="owner">@owner</option><option value="member">@member</option></select>',
		);
		expect(html).toContain(
			'<select name="Roles" data-type="6" required multiple><option value="Admin">@Admin</option></select>',
		);
		expect(html).toContain(
			'<option value="Admin">@Admin</option></select>',
		);
		expect(html).toContain('<option value="general">#general</option>');
		expect(html).toContain(
			'<input name="Image" data-type="19" type="text"',
		);
		expect(html).toContain(
			'<input type="radio" name="Size" data-type="21" required value="Big"><span>Big</span><small>large</small>',
		);
		expect(html).toContain(
			'<input type="checkbox" name="Tags" data-type="22" value="A" checked>',
		);
		expect(html).toContain(
			'<input type="checkbox" name="Agree" data-type="23" checked><span>Agree</span>',
		);
		// a color picker: a swatch beside the #RRGGBB that's sent
		expect(html).toContain(
			'<input type="color" class="color-swatch" value="#5865F2"',
		);
		expect(html).toContain('data-type="28"');
		expect(html).toContain('value="#5865F2" pattern="#?[0-9a-fA-F]{6}"');
	});

	it("an old modal: action rows of text inputs", () => {
		const html = renderModal(
			{
				title: "Write",
				components: [
					{
						type: 1,
						components: [
							{
								type: 4,
								custom_id: "value",
								label: "Message",
								style: 2,
								value: "hi",
							},
						],
					},
				],
			},
			entities,
			ctx,
		);
		expect(html).toContain(
			'<div class="field-label">Message<span class="req">*</span></div><textarea name="Message" data-type="4" required rows="4" placeholder="">hi</textarea>',
		);
	});
});

describe("every component and modal input, as drawn", () => {
	it("components v2 parts, with and without their options", () => {
		const components: Component[] = [
			{
				type: 1,
				components: [
					{ type: 2, style: 1, label: "Go", custom_id: "go" },
					{ type: 3, custom_id: "s", options: [] },
				],
			},
			{ type: 1 },
			{ type: 10 },
			{
				type: 9,
				components: [{ type: 10, content: "**beside**" }],
				accessory: {
					type: 11,
					media: { url: "https://a.example/t.png" },
					description: "A face",
					spoiler: true,
				},
			},
			{
				type: 9,
				components: [{ type: 10, content: "no media" }],
				accessory: { type: 11 },
			},
			{
				type: 9,
				components: [{ type: 10, content: "a button" }],
				accessory: { type: 2, style: 2, label: "Edit", custom_id: "e" },
			},
			{ type: 9, components: [{ type: 10, content: "alone" }] },
			{ type: 9 },
			{
				type: 11,
				media: { url: "https://a.example/x.png" },
				spoiler: true,
			},
			{ type: 11 },
			{ type: 12 },
			{ type: 13, file: { url: "attachment://a.txt" }, spoiler: true },
			{ type: 13, file: { url: "attachment://missing.txt" } },
			{ type: 13 },
			{ type: 14 },
			{ type: 14, divider: false, spacing: 2 },
			{
				type: 17,
				accent_color: 0x12,
				spoiler: true,
				components: [{ type: 10, content: "in" }],
			},
			{ type: 17, accent_color: null },
			{ type: 17 },
			{ type: 99 },
		];
		expect(
			renderComponents(
				components,
				message({
					components,
					attachments: [
						{ id: "1", filename: "a.txt", size: 2048, url: "" },
					] as ViewMessage["attachments"],
				}),
				ctx,
			),
		).toMatchSnapshot();
	});

	it("modal inputs, with and without their options", () => {
		const entities = {
			users: ["owner", "member"],
			roles: ["Admin"],
			channels: ["general"],
			names: {
				"100000000000000004": "owner",
				"100000000000000003": "Admin",
			},
		};
		const label = (
			l: string | undefined,
			component: Component,
			description?: string,
		) => ({
			type: 18,
			...(l !== undefined ? { label: l } : {}),
			...(description ? { description } : {}),
			component,
		});
		expect(
			renderModal(
				{
					title: "Every <input>",
					components: [
						{ type: 10, content: "**Read** this" },
						label(
							"Short",
							{
								type: 4,
								style: 1,
								custom_id: "a",
								value: "v",
								max_length: 10,
								placeholder: "p",
							},
							"A hint",
						),
						label("Long", { type: 4, style: 2, required: false }),
						label(undefined, { type: 4, custom_id: "nolabel" }),
						label("Fruit", {
							type: 3,
							options: [
								{ label: "Apple", value: "a", default: true },
								{ label: "Pear", value: "p" },
							],
						}),
						label("Fruits", {
							type: 3,
							max_values: 2,
							options: [{ label: "Apple", value: "a" }],
						}),
						label("Who", {
							type: 5,
							default_values: [
								{ id: "100000000000000004", type: "user" },
							],
						}),
						label("Whom", {
							type: 5,
							max_values: 3,
							required: false,
						}),
						label("Roles", {
							type: 6,
							default_values: [
								{ id: "100000000000000003", type: "role" },
							],
						}),
						label("Either", { type: 7, max_values: 2 }),
						label("Where", { type: 8 }),
						label("Files", {
							type: 19,
							file_types: [".png", ".jpg"],
						}),
						label("Any file", { type: 19, required: false }),
						label("Radio", {
							type: 21,
							options: [
								{
									label: "A",
									value: "a",
									default: true,
									description: "first",
								},
								{ label: "B", value: "b" },
							],
						}),
						label("Boxes", {
							type: 22,
							options: [
								{ label: "C", value: "c" },
								{
									label: "D",
									value: "d",
									default: true,
									description: "dee",
								},
							],
						}),
						label("Agree", { type: 23, value: true }, "Tick it"),
						label("Optional tick", { type: 23 }),
						label("Odd", { type: 98 }),
						{ type: 18 },
						{ type: 97 },
					],
				},
				entities,
				ctx,
			),
		).toMatchSnapshot();
		expect(
			renderModal(
				{
					title: "Rows",
					components: [
						{
							type: 1,
							components: [
								{
									type: 4,
									label: "Old",
									custom_id: "o",
									style: 1,
								},
							],
						},
						{ type: 1 },
					],
				},
				{ users: [], roles: [], channels: [] },
				ctx,
			),
		).toMatchSnapshot();
	});
});
