// How a rule reads in one line (the uxsamples list).

import type { AutodeleteRule } from "../../../db/guild-row";
import { durationFormat } from "../../../lib/duration-format";
import { assertNever } from "../../../lib/errors";

export function printrule(rule: AutodeleteRule): string {
	if (typeof rule.duration !== "number") {
		if (rule.duration.type === "autopublish" && rule.type === "channel") {
			return "Automatically publish messages in <#" + rule.channel + ">";
		} else return "Other rule";
	}
	if (rule.type === "prefix") {
		return `Remove messages starting with ${
			rule.prefix
		} after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "channel") {
		return `Remove messages in <#${
			rule.channel
		}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "user") {
		return `Remove messages from user <@${rule.user}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "role") {
		return `Remove messages from role <@&${rule.role}> after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "counting") {
		return `Remove messages in <#${
			rule.channel
		}> that do not count after ${durationFormat(rule.duration)}`;
	}
	if (rule.type === "textonly") {
		return `Remove text-only messages in <#${rule.channel}>`;
	}
	if (rule.type === "match") {
		return `Remove matching messages after ${durationFormat(rule.duration)}`;
	}
	return assertNever(rule);
}
