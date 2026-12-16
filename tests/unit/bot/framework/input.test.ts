// src/bot/framework/input.ts: an entity select's ids, branded by the select's type.

import * as d from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import { readInput } from "../../../../src/bot/framework/input";

const T = d.ComponentType;

/** a select press: `type`'s select, with `values` chosen */
const press = (type: number, values: string[], resolved = {}) =>
	readInput({
		type: d.InteractionType.MessageComponent,
		data: { custom_id: "x", component_type: type, values, resolved },
	} as unknown as d.APIInteraction)!.input;

/** a modal with one select field, `key` */
const modal = (key: string, type: number, values: string[]) =>
	readInput({
		type: d.InteractionType.ModalSubmit,
		data: {
			custom_id: "m",
			components: [
				{
					type: T.Label,
					component: { type, custom_id: key, values },
				},
			],
		},
	} as unknown as d.APIInteraction)!.input;

describe("Input's entity select ids", () => {
	it("gives the pressed select's ids by its type", () => {
		expect(press(T.ChannelSelect, ["1", "2"]).channels()).toEqual([
			"1",
			"2",
		]);
		expect(press(T.RoleSelect, ["3"]).roles()).toEqual(["3"]);
		expect(press(T.UserSelect, []).users()).toEqual([]);
	});

	it("gives a modal select's ids by its key", () => {
		expect(
			modal("channel", T.ChannelSelect, ["5"]).channels("channel"),
		).toEqual(["5"]);
	});

	it("throws for a select of another type, or no select", () => {
		expect(() => press(T.RoleSelect, ["3"]).channels()).toThrow(
			/the select: a select of type 6, not 8/,
		);
		expect(() => press(T.StringSelect, ["a"]).roles()).toThrow();
		expect(() =>
			modal("channel", T.ChannelSelect, ["5"]).channels(),
		).toThrow(/type none/);
		expect(() => modal("c", T.RoleSelect, ["5"]).channels("c")).toThrow();
	});

	it("splits a mentionable select: resolved roles, or ones isRole knows; the rest are users", () => {
		const input = press(T.MentionableSelect, ["1", "2", "3"], {
			roles: { "1": { id: "1" } },
		});
		expect(input.mentionables((id) => id === "2")).toEqual({
			roles: ["1", "2"],
			users: ["3"],
		});
		expect(() => input.roles()).toThrow();
	});
});
