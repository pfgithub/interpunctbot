// Forms and drafts: the modals the bot opens for a user, submitting them, and what a
// `draft` step typed in a chat box or filled in a form until an `enter` or a `submit`.

import {
	InteractionResponseType,
	InteractionType,
} from "discord-api-types/v10";
import {
	snowflake,
	type FakeChannel,
	type FakeMessage,
} from "../fake-discord.ts";
import type { RecordedCall } from "../fake-discord/protocol.ts";
import type { Step, StepFields, StepKind } from "./format.ts";
import type { Component } from "./view.ts";
import { optionType, selectKind, slashOptions } from "./entities.ts";
import { modalAnswers } from "./modal-answers.ts";
import { NothingToActOn, type At, type Sent } from "./target.ts";
import type { FlowSession } from "./runner.ts";

/** What forms and drafts read and keep of the session. */
type Session = Pick<
	FlowSession,
	| "channel"
	| "chatDrafts"
	| "discord"
	| "entity"
	| "formDrafts"
	| "guild"
	| "modals"
	| "role"
	| "user"
	| "users"
>;

/** A form's answers by field label (or custom_id). */
export type FormAnswers = Record<string, string | boolean | string[]>;

/** A modal the bot opened for a user, until they submit it. */
export type OpenModal = {
	data: { custom_id: string; title: string; components: Component[] };
	channel: FakeChannel;
	message?: FakeMessage;
};

/** What a `draft` send or slash typed in `as`'s chat box, as the step Enter sends. */
export function typedStep(session: Session, as: string): Step {
	const typed = session.chatDrafts.get(as);
	if (!typed)
		throw new Error(
			`${as} has typed nothing to send (a send or slash step with "draft": true first)`,
		);
	session.chatDrafts.delete(as);
	return { ...typed.step, as, in: typed.in };
}

/** A `draft` step: what it typed or filled in waits for an `enter` or a `submit`. */
export function saveDraft(
	session: Session,
	kind: StepKind,
	s: StepFields,
	as: string,
	where: string,
): void {
	if (kind === "submit") {
		if (!session.modals.has(as))
			throw new NothingToActOn(`no form is open for ${as}`);
		session.formDrafts.set(as, answersSoFar(session, as, s.submit));
		return;
	}
	// what Enter would send must be sendable: a slash command's options are checked now
	if (kind === "slash") slashOptions(session, s.slash, s.options);
	const { draft: _draft, ...rest } = s;
	session.chatDrafts.set(as, { step: rest, in: where });
}

/** What a draft submit filled in for `as`, then `more`. */
function answersSoFar(
	session: Session,
	as: string,
	more: FormAnswers,
): FormAnswers {
	return Object.assign(
		Object.create(null) as FormAnswers,
		session.formDrafts.get(as),
		more,
	);
}

/** Submits the form open for `at.as`: what a draft step filled in, then `answers`. */
export function submit(session: Session, answers: FormAnswers, at: At): Sent {
	const d = session.discord;
	const modal = session.modals.get(at.as);
	if (!modal) throw new NothingToActOn(`no form is open for ${at.as}`);
	session.modals.delete(at.as);
	const all = answersSoFar(session, at.as, answers);
	session.formDrafts.delete(at.as);
	// Discord sends what selects chose and the uploaded files in `resolved`
	const attachments: Record<string, unknown> = {};
	const chosen: { type: number; value: string }[] = [];
	const components = modalAnswers(modal.data.components, all, {
		attach: (filename) => {
			const id = snowflake();
			const url = `https://cdn.discordapp.com/ephemeral-attachments/${at.channel.id}/${id}/${filename}`;
			attachments[id] = {
				id,
				filename,
				size: 1024,
				url,
				proxy_url: url,
			};
			return id;
		},
		entity: (type, name) => {
			const id = session.entity(selectKind(type), name);
			chosen.push({ type: optionType(session, id), value: id });
			return id;
		},
	});
	const resolved = {
		...((d.resolvedFor(session.guild, chosen) as object | undefined) ?? {}),
		...(Object.keys(attachments).length ? { attachments } : {}),
	};
	return {
		interaction: d.interact(
			InteractionType.ModalSubmit,
			modal.channel,
			at.user,
			{
				custom_id: modal.data.custom_id,
				components,
				...(Object.keys(resolved).length ? { resolved } : {}),
			},
			modal.message ? { message: modal.message } : {},
		),
		source: modal.message,
	};
}

/**
 * For a step that doesn't wait: notes the form the bot opens once it answers
 * `interaction` (noteOpenedModal), whenever that is.
 */
export function noteModalWhenAnswered(
	session: Session,
	interaction: { id: string },
	at: { as: string; channel: FakeChannel },
	source: FakeMessage | undefined,
): void {
	const onCall = (call: RecordedCall) => {
		if (
			call.route !== "POST /interactions/:interaction/:token/callback" ||
			call.params.interaction !== interaction.id
		)
			return;
		session.discord.off("call", onCall);
		noteOpenedModal(session, interaction, at, source);
	};
	session.discord.on("call", onCall);
}

/** A form the bot opened in answer to `interaction`: `at.as` has it open now. */
export function noteOpenedModal(
	session: Session,
	interaction: { id: string },
	at: { as: string; channel: FakeChannel },
	source: FakeMessage | undefined,
): void {
	const responses = (session.discord.interactionResponses.get(
		interaction.id,
	) ?? []) as { kind: string; type?: number; data: OpenModal["data"] }[];
	const opened = responses.find(
		(r) =>
			r.kind === "callback" && r.type === InteractionResponseType.Modal,
	);
	if (!opened) return;
	session.formDrafts.delete(at.as);
	session.modals.set(at.as, {
		data: opened.data,
		channel: at.channel,
		...(source ? { message: source } : {}),
	});
}
