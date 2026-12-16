// Error samples as the bot sends them today, made with the framework's own helpers so
// they look exactly like the real ones: a failure a command reports, a permission
// error, and an internal error with its code (a sample: nothing is reported).

import {
	denial,
	fail,
	internalErrorText,
	createErrorCode,
	raw,
	reply,
	slashMention,
	type Ctx,
	type Response,
	type Text,
} from "../../framework";
import type { UserId } from "../../../lib/snowflake";

export const ERRORS = ["failure", "permission", "internal"] as const;
export type ErrorKind = (typeof ERRORS)[number];

/** An error a command finds and reports itself (fail). */
const failureText = (ctx: Ctx): Text =>
	ctx.t.styles.errors.failure(slashMention("autodelete list"));

/** The framework's internal-error text, which is markdown, as the real one is sent. */
function frameworkMarkdown(markdown: string): Text {
	// eslint-disable-next-line local/no-unlocalized-text -- the framework's own text (internalErrorText), no words of this feature
	return raw(markdown);
}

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
			return fail(failureText(ctx));
		case "permission": {
			// the denial a member without Manage Server gets, whoever asked for the sample
			const nobody = { ...ctx, user: { id: "0" as UserId, roles: [] } };
			const text = await denial(
				nobody,
				{ runner: ["manage_server"] },
				ctx.t.styles.errors.permissionAction,
			);
			return text
				? fail(text)
				: reply(ctx.t.styles.errors.noPermissionError, {
						visibility: "private",
					});
		}
		case "internal":
			// the internal-error text, the same on every surface, with a new code that no
			// report has
			return fail(
				frameworkMarkdown(internalErrorText(createErrorCode())),
			);
	}
}
