// Style samples of components v2 messages (layouts): containers with and without an
// accent color, text, separators, sections, galleries, a file, rows inside and outside a
// container, spoilers, and the confirmation before an act with no undo (plans/ux-style.md rule 10).

import {
	button,
	container,
	file,
	gallery,
	layout,
	noAnswer,
	raw,
	row,
	section,
	select,
	separator,
	textBlock,
	thumbnail,
	type GuildCtx,
	type InnerBlock,
	type Layout,
	type Media,
} from "../../framework";
import { discordCdn, loadingEmoji, markers } from "./images";
import { sampleLabel, postSample, type Topic } from "./topic";
import { choice, press } from "./route";

const BLURPLE = 0x5865f2;
/** Discord's red: the accent of a question before an act with no undo (plans/ux-style.md rule 10) */
const RED = 0xda373c;

/** Gallery items: Discord's default avatars, then the bot's emojis, with alt text. */
const images = (): Media[] => [
	...[0, 1, 2, 3, 4, 5].map((n) => ({
		url: discordCdn.avatar(n),
		description: `Discord's default avatar number ${n + 1}`,
	})),
	{
		url: discordCdn.emoji(markers.success, 256),
		description: "The success marker, a green check",
	},
	{
		url: discordCdn.emoji(markers.warning, 256),
		description: "The warning marker",
	},
	{
		url: discordCdn.emoji(markers.error, 256),
		description: "The error marker, a red cross",
	},
	{
		url: discordCdn.emoji(loadingEmoji(), 256),
		description: "The animated loading emoji",
	},
];

/** A text file made here, for a file component (a layout shows only the files it names). */
const textFile = (name: string) => ({
	name,
	data: new TextEncoder().encode(
		"A file component shows an uploaded file inside a components v2 message.\n",
	),
	contentType: "text/plain",
	description: "A sample text file",
});
const FILES = [textFile("styles-sample.txt"), textFile("styles-spoiler.txt")];

/** The text displays of sample 1: a heading, a body, subtext and the four separators. */
function textAndSeparators(userId: string): InnerBlock<never>[] {
	return [
		textBlock(raw("**A heading in bold** · 12 items")),
		textBlock(
			raw(
				"A body paragraph in a text display. It can have **bold**, `code`, [a link](https://interpunct.info) and a mention: " +
					`<@${userId}>.\n- a list\n- of two items`,
			),
		),
		textBlock(raw("-# Subtext: a hint under the body.")),
		separator(),
		textBlock("Above: a small separator with a divider (the default)."),
		separator({ spacing: "large" }),
		textBlock("Above: a large separator with a divider."),
		separator({ divider: false }),
		textBlock("Above: a small separator without a divider."),
		separator({ divider: false, spacing: "large" }),
		textBlock("Above: a large separator without a divider."),
	];
}

/** The sections of sample 1: with a thumbnail, with a button, with three texts. */
function sections(): InnerBlock<never>[] {
	return [
		section(
			[
				raw("**A section with a thumbnail**"),
				raw("The thumbnail sits beside up to three texts."),
			],
			thumbnail(discordCdn.avatar(0), {
				description: "Discord's default avatar",
			}),
		),
		section(
			raw("**A section with a button**: an item and its action"),
			button({ label: "Remove", customId: press("Remove") }),
		),
		section(
			[
				raw("**A section with three texts**"),
				raw("The second text."),
				raw("-# The third text, as subtext."),
			],
			button({
				label: "Edit",
				style: "primary",
				customId: press("Edit"),
			}),
		),
	];
}

function accentContainerSample(ctx: GuildCtx): Layout {
	return layout([
		textBlock(
			sampleLabel(
				"layouts",
				1,
				"a container with an accent color: text, the four separators, sections, a row inside; then a row and text outside it",
			),
		),
		container({ accent: BLURPLE }, [
			...textAndSeparators(ctx.user.id),
			...sections(),
			separator(),
			textBlock(raw("-# Below: a row of buttons inside the container.")),
			row(
				button({
					label: "Save",
					style: "primary",
					customId: press("Save"),
				}),
				button({
					label: "Preview",
					customId: press("Preview"),
				}),
				button({ label: "Cancel", customId: press("Cancel") }),
			),
		]),
		row(
			button({ label: "Outside", customId: press("Outside") }),
			button({
				label: "Help",
				url: "https://interpunct.info/help",
			}),
		),
		textBlock("A text display outside the container, after a row."),
	]);
}

function gallerySample(): Layout {
	return layout([
		textBlock(
			sampleLabel(
				"layouts",
				2,
				"media galleries of 1, 2, 3, 4 and 5 items in a container without an accent color, then 10 outside it",
			),
		),
		container(
			{},
			[1, 2, 3, 4, 5].flatMap((n) => [
				textBlock(`A gallery of ${n}:`),
				gallery(images().slice(0, n)),
			]),
		),
		textBlock("A gallery of 10, outside a container:"),
		gallery(images()),
	]);
}

function fileAndSpoilerSample(): Layout {
	return layout(
		[
			textBlock(
				sampleLabel(
					"layouts",
					3,
					"a file, spoilers (an image, a thumbnail, a file, a whole container) and a select menu in a container",
				),
			),
			container({}, [
				textBlock("A file component:"),
				file(FILES[0]!.name),
				textBlock("A spoilered image beside one that isn't:"),
				gallery([{ ...images()[3]!, spoiler: true }, images()[4]!]),
				section(
					"A section with a spoilered thumbnail",
					thumbnail(discordCdn.avatar(5), {
						description: "Discord's default avatar",
						spoiler: true,
					}),
				),
				row(
					select({
						placeholder: "A select menu in a container",
						customId: choice("string"),
						options: [
							{ label: "One", value: "one" },
							{ label: "Two", value: "two" },
						],
					}),
				),
			]),
			container({ spoiler: true }, [
				textBlock("A spoilered container: click to show it."),
				file(FILES[1]!.name, { spoiler: true }),
			]),
		],
		{ files: FILES },
	);
}

function noContainerSample(): Layout {
	return layout([
		textBlock(
			sampleLabel(
				"layouts",
				4,
				"no container: text displays and a row at the top level",
			),
		),
		textBlock(raw("**A layout without a container**")),
		textBlock("Text displays at the top level have no background."),
		row(button({ label: "Next", customId: press("Next") })),
	]);
}

function confirmationSample(): Layout {
	return layout([
		textBlock(
			sampleLabel(
				"layouts",
				5,
				"a destructive confirmation: the red accent (nothing is deleted)",
			),
		),
		container({ accent: RED }, [
			textBlock(raw("**Delete the last 25 messages in this channel?**")),
			textBlock("Pinned messages are kept. You can't undo this."),
			row(
				button({
					label: "Delete 25 messages",
					style: "danger",
					customId: press("Delete 25 messages"),
				}),
				button({ label: "Cancel", customId: press("Cancel") }),
			),
		]),
	]);
}

/** The samples, in the order they are posted. */
const SAMPLES: ((ctx: GuildCtx) => Layout)[] = [
	accentContainerSample,
	gallerySample,
	fileAndSpoilerSample,
	noContainerSample,
	confirmationSample,
];

export const layoutsTopic: Topic = {
	summary:
		"components v2: containers with and without an accent color, text, separators, sections with a thumbnail or a button, galleries of 1 to 10, a file, rows, spoilers, a confirmation",
	async post(ctx) {
		for (const sample of SAMPLES) await postSample(ctx, sample(ctx));
		return noAnswer;
	},
};
