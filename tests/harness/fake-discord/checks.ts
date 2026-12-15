// What Discord refuses in a message, modal or autocomplete answer (400 Invalid Form Body),
// checked by the fake Discord's routes.

import { ComponentType } from "discord-api-types/v10";
import type { FakeMessage } from "./world.ts";
import { DiscordError, type SentJson } from "./protocol.ts";
import { allComponents } from "../../../demo/flow/view.ts";

/**
 * Discord's rules for a message body (resources/message.mdx, components/reference.mdx):
 * a components v2 message (flag 1 << 15) has no content, embeds or poll and at most 40
 * components; a legacy one at most 5 rows. On an edit (`existing`), the v2 flag can be
 * set, when the edit clears the content (null) and embeds ([]) the message has, but
 * never removed, and a v2 message gets no content or embeds. Throws Discord's 400.
 */
export function checkMessageBody(body: SentJson, existing?: FakeMessage) {
	const v2 = checkV2Flag(body, existing);
	checkLimits(body);
	checkRows(body?.components, v2);
}

const V2 = 1 << 15;

/** Discord's 400 Invalid Form Body, saying why. */
const invalid = (why: string): never => {
	throw new DiscordError(400, 50035, "Invalid Form Body: " + why);
};

/** The v2 flag rules of checkMessageBody; returns whether the message is v2 after it. */
function checkV2Flag(body: SentJson, existing?: FakeMessage): boolean {
	const hasContent = body?.content != null && body.content !== "";
	const hasEmbeds = Array.isArray(body?.embeds) && body.embeds.length > 0;
	const setsV2 = ((body?.flags ?? 0) & V2) !== 0;
	const v2 = existing ? (existing.flags & V2) !== 0 || setsV2 : setsV2;
	if (existing && existing.flags & V2 && body?.flags != null && !setsV2)
		invalid("IS_COMPONENTS_V2 can't be removed");
	if (v2 && (hasContent || hasEmbeds || body?.poll != null))
		invalid("a components v2 message has no content, embeds or poll");
	if (existing && !(existing.flags & V2) && setsV2)
		checkSwitchToV2(body, existing);
	return v2;
}

/** An edit that sets the v2 flag clears the content and embeds the message has. */
function checkSwitchToV2(body: SentJson, existing: FakeMessage) {
	// JSON has no undefined: the key must be there, as null
	if (existing.content !== "" && !("content" in body && body.content == null))
		invalid("setting IS_COMPONENTS_V2 needs content: null");
	if (existing.embeds.length > 0 && !Array.isArray(body.embeds))
		invalid("setting IS_COMPONENTS_V2 needs embeds: []");
}

/** The top-level component rules: 5 action rows (legacy) or 40 components (v2). */
function checkRows(components: SentJson[] | undefined, v2: boolean) {
	if (!components) return;
	if (!v2 && components.length > 5) invalid("more than 5 action rows");
	const count = (list: SentJson[]): number =>
		list.reduce(
			(n, c) =>
				n +
				1 +
				(c.components ? count(c.components) : 0) +
				(c.accessory ? 1 : 0),
			0,
		);
	if (v2 && count(components) > 40) invalid("more than 40 components");
	if (!v2 && components.some((c) => c.type !== 1))
		invalid("components v2 types need IS_COMPONENTS_V2");
}

/**
 * Discord's length and count limits on a message body (resources/message.mdx "Embed
 * Limits", components/reference.mdx): content, embeds, and every button and select
 * however deep (action rows, sections, containers).
 */
/** Discord's "Must be N or fewer in length" for a string longer than `max`. */
function over(what: string, value: unknown, max: number): void {
	if (typeof value === "string" && value.length > max)
		invalid(`${what}: Must be ${max} or fewer in length.`);
}

function checkLimits(body: SentJson) {
	over("content", body?.content, 2000);
	checkEmbedLimits(Array.isArray(body?.embeds) ? body.embeds : []);
	for (const c of allComponents(body?.components ?? []) as SentJson[])
		checkComponentLimits(c);
}

/** Up to 10 embeds, each part's length, and 6000 characters in all. */
function checkEmbedLimits(embeds: SentJson[]): void {
	if (embeds.length > 10) invalid("embeds: more than 10");
	let total = 0;
	const count = (what: string, value: unknown, max: number) => {
		over(what, value, max);
		if (typeof value === "string") total += value.length;
	};
	for (const e of embeds) {
		count("embed title", e.title, 256);
		count("embed description", e.description, 4096);
		count("embed footer", e.footer?.text, 2048);
		count("embed author", e.author?.name, 256);
		if ((e.fields?.length ?? 0) > 25) invalid("embed: more than 25 fields");
		for (const f of e.fields ?? []) {
			count("embed field name", f.name, 256);
			count("embed field value", f.value, 1024);
		}
	}
	if (total > 6000) invalid("embeds: more than 6000 characters in all");
}

/** One component's limits: custom_id, a row's contents, a button's label, a select's. */
function checkComponentLimits(c: SentJson): void {
	over("custom_id", c.custom_id, 100);
	if (c.type === ComponentType.ActionRow) {
		const n = c.components?.length ?? 0;
		if (n > 5) invalid("action row: more than 5 components");
		if (n > 1 && c.components.some((x: SentJson) => x.type !== 2))
			invalid("action row: a select menu is alone in its row");
	}
	if (c.type === ComponentType.Button) over("button label", c.label, 80);
	if (c.type >= 3 && c.type <= 8) {
		over("select placeholder", c.placeholder, 150);
		if ((c.options?.length ?? 0) > 25)
			invalid("select: more than 25 options");
		for (const o of c.options ?? []) {
			over("select option label", o.label, 100);
			over("select option value", o.value, 100);
			over("select option description", o.description, 100);
		}
	}
}

/** Discord's limits on a modal (type 9 callback): title, custom_id, labels. */
export function checkModal(data: SentJson) {
	over("modal title", data?.title, 45);
	over("modal custom_id", data?.custom_id, 100);
	for (const c of allComponents(data?.components ?? []) as SentJson[]) {
		over("custom_id", c.custom_id, 100);
		over("label", c.label, 45);
		over(
			"placeholder",
			c.placeholder,
			c.type === ComponentType.TextInput ? 100 : 150,
		);
		if (c.type === ComponentType.TextInput) over("value", c.value, 4000);
	}
}

/** Discord's limits on autocomplete choices (type 8 callback). */
export function checkChoices(data: SentJson) {
	const choices: SentJson[] = data?.choices ?? [];
	if (choices.length > 25) invalid("choices: more than 25");
	for (const c of choices) {
		if (
			typeof c.name !== "string" ||
			c.name.length < 1 ||
			c.name.length > 100
		)
			invalid("choice name: Must be between 1 and 100 in length.");
		if (typeof c.value === "string" && c.value.length > 100)
			invalid("choice value: Must be 100 or fewer in length.");
	}
}
