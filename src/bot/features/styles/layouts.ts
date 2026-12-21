// Style samples of components v2 messages (layouts): containers with and without an
// accent color, text, separators, sections, galleries, a file, rows inside and outside a
// container, spoilers, the confirmation before an act with no undo (plans/ux-style.md rule
// 10), and collapsibles and overflow menus.

import {
	button,
	collapsible,
	container,
	file,
	gallery,
	layout,
	mention,
	overflowMenu,
	row,
	section,
	select,
	separator,
	textBlock,
	thumbnail,
	type Catalog,
	type GuildCtx,
	type Text,
	type InnerBlock,
	type Layout,
	type Media,
	type Upload,
} from "../../framework";
import { discordCdn, loadingEmoji, markers } from "./images";
import { messageSample, type Topic } from "./topic";
import { choice, press } from "./route";

type Words = Catalog["styles"]["layouts"];

const BLURPLE = 0x5865f2;
/** Discord's red: the accent of a question before an act with no undo (plans/ux-style.md rule 10) */
const RED = 0xda373c;

/** Gallery items: Discord's default avatars, then the bot's emojis, with alt text. */
const images = (l: Words): Media[] => [
	...[0, 1, 2, 3, 4, 5].map((n) => ({
		url: discordCdn.avatar(n),
		description: l.avatar(n + 1),
	})),
	{
		url: discordCdn.emoji(markers.success, 256),
		description: l.successMarker,
	},
	{
		url: discordCdn.emoji(markers.warning, 256),
		description: l.warningMarker,
	},
	{
		url: discordCdn.emoji(markers.error, 256),
		description: l.errorMarker,
	},
	{
		url: discordCdn.emoji(loadingEmoji(), 256),
		description: l.loadingEmoji,
	},
];

/** The sample files' names: a layout shows only the files it names. */
const FILE_NAMES = ["styles-sample.txt", "styles-spoiler.txt"] as const;

/** The text files made here, for file components. */
const files = (l: Words): Upload[] =>
	FILE_NAMES.map((name) => ({
		name,
		data: l.fileText,
		contentType: "text/plain",
		description: l.fileDescription,
	}));

/** The text displays of sample 1: a heading, a body, subtext and the four separators. */
function textAndSeparators(l: Words, userId: string): InnerBlock<never>[] {
	return [
		textBlock(l.heading),
		textBlock(l.body(mention({ user: userId, ping: false }))),
		textBlock(l.subtext),
		separator(),
		textBlock(l.smallDivider),
		separator({ spacing: "large" }),
		textBlock(l.largeDivider),
		separator({ divider: false }),
		textBlock(l.smallNoDivider),
		separator({ divider: false, spacing: "large" }),
		textBlock(l.largeNoDivider),
	];
}

/** The sections of sample 1: with a thumbnail, with a button, with three texts. */
function sections(l: Words): InnerBlock<never>[] {
	return [
		section(
			[l.thumbnailSection, l.thumbnailBeside],
			thumbnail(discordCdn.avatar(0), {
				description: l.defaultAvatar,
			}),
		),
		section(
			l.buttonSection,
			button({ label: l.remove, customId: press("Remove") }),
		),
		section(
			[l.threeTexts, l.secondText, l.thirdText],
			button({
				label: l.edit,
				style: "primary",
				customId: press("Edit"),
			}),
		),
	];
}

function accentContainerSample(ctx: GuildCtx, label: Text): Layout {
	const t = ctx.guildT;
	const l = t.styles.layouts;
	return layout([
		textBlock(label),
		container({ accent: BLURPLE }, [
			...textAndSeparators(l, ctx.user.id),
			...sections(l),
			separator(),
			textBlock(l.rowBelow),
			row(
				button({
					label: l.save,
					style: "primary",
					customId: press("Save"),
				}),
				button({
					label: l.preview,
					customId: press("Preview"),
				}),
				button({ label: l.cancel, customId: press("Cancel") }),
			),
		]),
		row(
			button({ label: l.outside, customId: press("Outside") }),
			button({
				label: l.help,
				url: "https://interpunct.info/help",
			}),
		),
		textBlock(l.textOutside),
	]);
}

function gallerySample(ctx: GuildCtx, label: Text): Layout {
	const t = ctx.guildT;
	const l = t.styles.layouts;
	return layout([
		textBlock(label),
		container(
			{},
			[1, 2, 3, 4, 5].flatMap((n) => [
				textBlock(l.galleryOf(n)),
				gallery(images(l).slice(0, n)),
			]),
		),
		textBlock(l.galleryOfTen),
		gallery(images(l)),
	]);
}

function fileAndSpoilerSample(ctx: GuildCtx, label: Text): Layout {
	const t = ctx.guildT;
	const l = t.styles.layouts;
	return layout(
		[
			textBlock(label),
			container({}, [
				textBlock(l.fileComponent),
				file(FILE_NAMES[0]),
				textBlock(l.spoileredImage),
				gallery([{ ...images(l)[3]!, spoiler: true }, images(l)[4]!]),
				section(
					l.spoileredThumbnail,
					thumbnail(discordCdn.avatar(5), {
						description: l.defaultAvatar,
						spoiler: true,
					}),
				),
				row(
					select({
						placeholder: l.selectInContainer,
						customId: choice("string"),
						options: [
							{ label: l.one, value: "one" },
							{ label: l.two, value: "two" },
						],
					}),
				),
			]),
			container({ spoiler: true }, [
				textBlock(l.spoileredContainer),
				file(FILE_NAMES[1], { spoiler: true }),
			]),
		],
		{ files: files(l) },
	);
}

function noContainerSample(ctx: GuildCtx, label: Text): Layout {
	const t = ctx.guildT;
	const l = t.styles.layouts;
	return layout([
		textBlock(label),
		textBlock(l.noContainer),
		textBlock(l.topLevel),
		row(button({ label: l.next, customId: press("Next") })),
	]);
}

function confirmationSample(ctx: GuildCtx, label: Text): Layout {
	const t = ctx.guildT;
	const l = t.styles.layouts;
	return layout([
		textBlock(label),
		container({ accent: RED }, [
			textBlock(l.deleteQuestion),
			textBlock(l.noUndo),
			row(
				button({
					label: l.delete,
					style: "danger",
					customId: press("Delete 25 messages"),
				}),
				button({ label: l.cancel, customId: press("Cancel") }),
			),
		]),
	]);
}

function foldsAndMenusSample(ctx: GuildCtx, label: Text): Layout {
	const l = ctx.guildT.styles.layouts;
	return layout([
		textBlock(label),
		container({ accent: BLURPLE }, [
			section(
				l.menuSection,
				overflowMenu(
					{
						items: [
							{
								label: l.rename,
								description: l.renameDescription,
								emoji: "✏️",
								customId: press("Rename"),
							},
							{
								label: l.duplicate,
								customId: press("Duplicate"),
							},
						],
					},
					{
						label: l.dangerZone,
						items: [
							{
								label: l.remove,
								danger: true,
								customId: press("Remove"),
							},
						],
					},
				),
			),
			textBlock(l.menuRow),
			row(
				button({
					label: l.save,
					style: "primary",
					customId: press("Save"),
				}),
				overflowMenu({
					items: [
						{ label: l.preview, customId: press("Preview") },
						{ label: l.website, url: "https://interpunct.info" },
					],
				}),
			),
			collapsible({
				label: l.foldInContainer,
				blocks: [textBlock(l.foldInContainerBody)],
			}),
		]),
		collapsible(
			{
				label: l.foldOpen,
				description: l.foldOpenDescription,
				expanded: true,
				blocks: [textBlock(l.foldOpenBody)],
			},
			{
				label: l.foldClosed,
				blocks: [
					textBlock(l.foldClosedBody),
					row(button({ label: l.next, customId: press("Next") })),
				],
			},
		),
	]);
}

export const layoutsTopic: Topic = {
	summary: (t) => t.styles.layouts.summary,
	samples: (t) => {
		const l = t.styles.layouts;
		return [
			messageSample(l.accentLabel, accentContainerSample),
			messageSample(l.galleryLabel, gallerySample),
			messageSample(l.fileLabel, fileAndSpoilerSample),
			messageSample(l.noContainerLabel, noContainerSample),
			messageSample(l.confirmationLabel, confirmationSample),
			messageSample(l.foldsLabel, foldsAndMenusSample),
		];
	},
};
