import { describe, expect, it } from "vitest";
import { COMPONENT as C, FLAG } from "../../../demo/flow/view";
import { compactText } from "../../../demo/ui/editor-compact";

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
});
