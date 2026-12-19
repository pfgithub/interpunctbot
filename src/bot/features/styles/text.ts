// Style samples of text: Discord's markdown, and mentions, timestamps and emoji.

import {
	timestamp,
	channelMention,
	emoji,
	joinText,
	MAX_CONTENT,
	mention,
	raw,
	slashMention,
	type Text,
} from "../../framework";
import { rulesEmoji } from "../games/shared/buttons";
import { loadingEmoji, markers } from "./images";
import { messageSample, someRole, type Topic } from "./topic";
import { markdownOf } from "../../framework";

/** A message of the label and then the sample. */
const sample = (head: Text, body: Text) =>
	({ text: joinText([head, body], "\n") }) as const;

/** Emoji markup (custom emoji as `<:name:id>`, unicode emoji), no words, as markdown. */
function emojiText(markdown: string): Text {
	// eslint-disable-next-line local/no-unlocalized-text -- emoji only, no words
	return raw(markdown);
}

export const markdownTopic: Topic = {
	summary: (t) => t.styles.markdown.summary,
	samples: (t) => [
		...t.styles.markdown.samples.map(({ what, body }) =>
			messageSample(what, (_ctx, label) => sample(label, body)),
		),
		messageSample(
			t.styles.markdown.longMessage(MAX_CONTENT),
			(_ctx, label) =>
				// the label, a newline and the filler
				sample(
					label,
					t.styles.markdown.longText(
						MAX_CONTENT - markdownOf(label).length - 1,
					),
				),
		),
	],
};

/** The timestamp formats, in the order the sample shows them. */
const FORMATS = ["t", "T", "d", "D", "f", "F", "R"] as const;

export const mentionsTopic: Topic = {
	summary: (t) => t.styles.mentions.summary,
	samples: (t) => {
		const m = t.styles.mentions;
		return [
			messageSample(m.mentionsLabel, (ctx, label) => {
				const me = mention({ user: ctx.user.id, ping: false });
				const botId = ctx.guilds.botUserId;
				// the bot's own mention, once it knows its id
				const bot =
					botId === undefined
						? undefined
						: mention({ user: botId, ping: false });
				const role = someRole(ctx);
				return {
					text: m.mentions(label, {
						me,
						bot,
						role: role ? mention({ role, ping: false }) : m.noRole,
						channel: channelMention(ctx.channelId),
					}),
				};
			}),
			messageSample(m.slashLabel, (_ctx, label) => ({
				text: m.slash(label, {
					help: slashMention("help"),
					autodelete: slashMention("autodelete"),
					play: slashMention("play"),
					styles: slashMention("styles"),
				}),
			})),
			messageSample(m.timestampsLabel, (ctx, label) => {
				const now = Math.floor(ctx.now() / 1000);
				return {
					text: joinText(
						[
							label,
							...FORMATS.map((f) =>
								m.timestamp(f, m.formats[f], timestamp(now, f)),
							),
							m.noFormat(timestamp(now)),
							m.relative(
								timestamp(now - 3600, "R"),
								timestamp(now + 3 * 86400, "R"),
							),
						],
						"\n",
					),
				};
			}),
			messageSample(m.customLabel, (_ctx, label) => ({
				text: m.custom(label, {
					success: emojiText(markers.success),
					warning: emojiText(markers.warning),
					error: emojiText(markers.error),
					loading: emojiText(loadingEmoji()),
					rules: emojiText(rulesEmoji()),
					paperSoccer: emojiText(
						["ps_00000001", "ps_01111114", "ps_00111110"]
							.map(emoji)
							.join(" "),
					),
				}),
			})),
			messageSample(m.unicodeLabel, (_ctx, label) => ({
				text: m.unicode(label),
			})),
			// emoji alone, which Discord shows large: no label, the command says which
			messageSample(m.unicodeOnlyLabel, () => ({
				text: emojiText("🎉🪨📄✂️"),
			})),
			messageSample(m.customOnlyLabel, () => ({
				text: emojiText(
					markers.success + markers.warning + markers.error,
				),
			})),
		];
	},
};
