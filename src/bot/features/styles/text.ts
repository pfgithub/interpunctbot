// Style samples of text: Discord's markdown, and mentions, timestamps and emoji.

import {
	channelMention,
	emoji,
	joinText,
	MAX_CONTENT,
	mention,
	noAnswer,
	raw,
	slashMention,
	type Text,
} from "../../framework";
import { rulesEmoji } from "../games/shared/buttons";
import { loadingEmoji, markers } from "./images";
import { sampleLabel, postSample, someRole, type Topic } from "./topic";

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
	async post(ctx) {
		const t = ctx.guildT;
		let n = 0;
		for (const { what, body } of t.styles.markdown.samples)
			await postSample(
				ctx,
				sample(sampleLabel(t, "markdown", ++n, what), body),
			);
		const head = sampleLabel(
			t,
			"markdown",
			n + 1,
			t.styles.markdown.longMessage(MAX_CONTENT),
		);
		await postSample(
			ctx,
			// the label, a newline and the filler
			sample(
				head,
				t.styles.markdown.longText(
					MAX_CONTENT - head.markdown.length - 1,
				),
			),
		);
		return noAnswer;
	},
};

/** A timestamp (`seconds` since 1970) in a format: markup without words. */
function timestamp(seconds: number, format?: string): Text {
	// eslint-disable-next-line local/no-unlocalized-text -- timestamp markup, no words
	return raw(`<t:${seconds}${format ? ":" + format : ""}>`);
}

/** The timestamp formats, in the order the sample shows them. */
const FORMATS = ["t", "T", "d", "D", "f", "F", "R"] as const;

export const mentionsTopic: Topic = {
	summary: (t) => t.styles.mentions.summary,
	async post(ctx) {
		const t = ctx.guildT;
		const m = t.styles.mentions;
		const me = mention({ user: ctx.user.id, ping: false });
		const botId = ctx.guilds.botUserId;
		// the bot's own mention, once it knows its id
		const bot =
			botId === undefined
				? m.noBot
				: m.bot(mention({ user: botId, ping: false }));
		const role = someRole(ctx);
		await postSample(ctx, {
			text: m.mentions(sampleLabel(t, "mentions", 1, m.mentionsLabel), {
				me,
				bot,
				role: role ? mention({ role, ping: false }) : m.noRole,
				channel: channelMention(ctx.channelId),
			}),
		});
		await postSample(ctx, {
			text: m.slash(sampleLabel(t, "mentions", 2, m.slashLabel), {
				help: slashMention("help"),
				autodelete: slashMention("autodelete"),
				play: slashMention("play"),
				styles: slashMention("styles"),
			}),
		});
		const now = Math.floor(ctx.now() / 1000);
		await postSample(ctx, {
			text: joinText(
				[
					sampleLabel(t, "mentions", 3, m.timestampsLabel),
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
		});
		await postSample(ctx, {
			text: m.custom(sampleLabel(t, "mentions", 4, m.customLabel), {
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
		});
		await postSample(ctx, {
			text: m.unicode(sampleLabel(t, "mentions", 5, m.unicodeLabel)),
		});
		await postSample(ctx, {
			text: sampleLabel(t, "mentions", 6, m.emojiOnlyLabel),
		});
		await postSample(ctx, { text: emojiText("🎉🪨📄✂️") });
		await postSample(ctx, {
			text: emojiText(markers.success + markers.warning + markers.error),
		});
		return noAnswer;
	},
};
