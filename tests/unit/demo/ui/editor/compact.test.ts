import { describe, expect, it } from "vitest";
import { COMPONENT as C, FLAG } from "../../../../../sim/flow/view";
import { compactText } from "../../../../../demo/ui/editor/compact";

describe("compactText", () => {
	it("a message: one line per part, indented by what holds it", () => {
		expect(
			compactText({
				flags: FLAG.V2 | FLAG.EPHEMERAL,
				components: [
					{
						type: C.CONTAINER,
						accent_color: 0x5865f2,
						components: [
							{
								type: C.SECTION,
								components: [
									{
										type: C.TEXT_DISPLAY,
										content: "Hi\nthere",
									},
								],
								accessory: {
									type: C.BUTTON,
									style: 2,
									label: "Edit",
									custom_id: "edit",
								},
							},
							{
								type: C.ROW,
								components: [
									{
										type: C.STRING_SELECT,
										custom_id: "pick",
										placeholder: "Pick one",
										options: [
											{
												label: "A",
												value: "a",
												default: true,
											},
											{ label: "B", value: "B" },
										],
									},
								],
							},
						],
					},
				],
			}),
		).toBe(
			[
				"message v2 ephemeral",
				"  container #5865f2",
				"    section",
				'      text "Hi\\nthere"',
				'      beside: button secondary "Edit" #edit',
				"    row",
				'      select "Pick one" #pick',
				'        option "A" ="a" default',
				'        option "B"',
			].join("\n"),
		);
	});
	it("a modal", () => {
		expect(
			compactText({
				title: "Rename",
				custom_id: "rn",
				components: [
					{
						type: C.LABEL,
						label: "Name",
						component: {
							type: C.TEXT_INPUT,
							style: 1,
							custom_id: "name",
						},
					},
				],
			}),
		).toBe(
			[
				'modal "Rename" #rn',
				'  label "Name"',
				"    input short #name",
			].join("\n"),
		);
	});
	it("every kind, with and without each of its parts", () => {
		expect(
			compactText({
				content: "Hello",
				embeds: [{ title: "An embed" }],
				components: [
					{
						type: C.ROW,
						components: [
							{ type: C.BUTTON, label: "Plain" },
							{
								type: C.BUTTON,
								style: 5,
								url: "https://a.example",
								emoji: { name: "🎲" },
								disabled: true,
							},
							{
								type: C.BUTTON,
								style: 9,
								emoji: { id: "12", name: "dice" },
								custom_id: "odd",
							},
							{ type: C.BUTTON, style: 1, emoji: { id: "13" } },
						],
					},
					{
						type: C.ROW,
						components: [
							{
								type: C.USER_SELECT,
								custom_id: "u",
								min_values: 0,
							},
							{ type: C.ROLE_SELECT, max_values: 3 },
							{ type: C.CHANNEL_SELECT, disabled: true },
							{
								type: C.MENTIONABLE_SELECT,
								placeholder: "Who",
							},
							{
								type: C.STRING_SELECT,
								options: [
									{
										label: "Same",
										value: "Same",
										emoji: { name: "🍎" },
										description: "A fruit",
									},
								],
							},
						],
					},
					{
						type: C.CONTAINER,
						spoiler: true,
						accent_color: 0x12,
						components: [
							{ type: C.TEXT_DISPLAY },
							{
								type: C.SECTION,
								components: [
									{ type: C.TEXT_DISPLAY, content: "x" },
								],
							},
							{ type: C.THUMBNAIL },
							{
								type: C.THUMBNAIL,
								media: { url: "https://a.example/t.png" },
								description: "A face",
								spoiler: true,
							},
							{
								type: C.MEDIA_GALLERY,
								items: [
									{
										media: {
											url: "https://a.example/1.png",
										},
									},
									{
										media: {
											url: "https://a.example/2.png",
										},
										description: "Two",
										spoiler: true,
									},
								],
							},
							{ type: C.MEDIA_GALLERY },
							{ type: C.FILE },
							{
								type: C.FILE,
								file: { url: "attachment://a.txt" },
								spoiler: true,
							},
							{ type: C.SEPARATOR },
							{ type: C.SEPARATOR, spacing: 2, divider: false },
							{ type: C.SEPARATOR, spacing: 1, divider: true },
						],
					},
					{ type: C.CONTAINER, accent_color: null },
					{ type: C.CONTAINER },
					{
						type: 99,
						id: 4,
						components: [{ type: C.TEXT_DISPLAY, content: "in" }],
					},
					{ type: 98 },
				],
			}),
		).toMatchSnapshot();
	});
	it("a modal's inputs and labels", () => {
		expect(
			compactText({
				title: "Form",
				components: [
					{
						type: C.LABEL,
						label: "Story",
						description: "Tell it",
						component: {
							type: C.TEXT_INPUT,
							style: 2,
							label: "Old label",
							custom_id: "s",
							placeholder: "Once",
							required: false,
						},
					},
					{ type: C.LABEL },
					{ type: C.TEXT_INPUT, required: true },
					{
						type: C.LABEL,
						label: "Pick",
						component: {
							type: C.STRING_SELECT,
							custom_id: "p",
							min_values: 1,
							max_values: 2,
							options: [{ label: "A", value: "a" }],
						},
					},
				],
			}),
		).toMatchSnapshot();
	});
});
