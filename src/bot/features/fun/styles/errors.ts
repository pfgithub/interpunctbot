// Error samples as the bot sends them today, made with the framework's own helpers so
// they look exactly like the real ones: a failure a command reports, a permission
// error, and an internal error with its code (a sample: nothing is reported).

import {
	denial,
	fail,
	INTERACTION_INTERNAL_ERROR,
	md,
	newErrorCode,
	raw,
	reply,
	slashMention,
	textInternalErrorText,
	type Ctx,
	type Response,
	type Text,
} from "../../../framework";

export const ERRORS = ["failure", "permission", "internal"] as const;
export type ErrorKind = (typeof ERRORS)[number];

/** An error a command finds and reports itself (fail). */
export const failureText = (): Text =>
	md`I can't find rule 7. To see the rules and their numbers, use ${slashMention("autodelete list")}.`;

/**
 * The error, answered as the surface answers it: on a text command a reply with the
 * error marker (following the server's command errors setting), on a press a private
 * reply.
 */
export async function errorSample(
	ctx: Ctx,
	kind: ErrorKind,
): Promise<Response> {
	switch (kind) {
		case "failure":
			return fail(failureText());
		case "permission": {
			// the denial a member without Manage Server gets, whoever asked for the sample
			const nobody = { ...ctx, user: { id: "0", roles: [] } };
			const text = await denial(nobody, { runner: ["manage_bot"] });
			return text
				? fail(text)
				: reply(
						"Everyone in this server has Manage Server, so there is no permission error to show.",
						{ visibility: "private" },
					);
		}
		case "internal":
			// the internal-error answers' texts, with a new code that no report has
			return ctx.surface === "text"
				? fail(raw(textInternalErrorText(newErrorCode())))
				: reply(raw(INTERACTION_INTERNAL_ERROR), {
						visibility: "private",
					});
	}
}
