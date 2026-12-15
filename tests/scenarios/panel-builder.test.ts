// The /panel builder's emojis (src/bot/features/panels/builder.ts): a role button takes
// the server emoji named like its role, and a button's emoji menu lists the server's.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { FlowSession } from "../../demo/flow/runner";
import { messageTranscript } from "../../demo/flow/view";
import type { Step, World } from "../../demo/flow/format";

const WORLD: World = {
	botRoleOnTop: true,
	roles: [{ name: "Cool" }],
	channels: [{ name: "general" }],
	users: [{ name: "owner", owner: true }],
	emojis: ["cool", "wave"],
};

describe("/panel builder", () => {
	const t = useBot();

	it("a role button takes the emoji named like its role; its emoji menu lists the server's", async () => {
		const session = new FlowSession(t.discord, WORLD);
		expect((await session.start()).every((r) => r.ok)).toBe(true);
		const step = async (s: Step) => {
			const r = await session.run({ as: "owner", in: "general", ...s });
			expect(r.error, JSON.stringify(s)).toBeUndefined();
		};
		const text = () =>
			t.discord.redact(
				messageTranscript(
					session.view(
						session
							.messagesFor(
								session.channel("general"),
								session.user("owner"),
							)
							.at(-1)!,
					),
					session.names(),
				),
			);
		await step({ slash: "panel" });
		await step({ select: ["Cool"], placeholder: "Add role buttons" });
		expect(text()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /panel):
			  ## 🔘 A message with buttons
			  -# Members press a role's button to get it, and again to take it off. Press a button to change it.
			  -# No text yet: **Write the text** puts a line above the buttons.
			  [:cool: Cool]
			  [✏️ Write the text] [🔗 Add a link]
			  ⟨select: Add role buttons⟩
			  ⟨select: Post in⟩
			  [Post]"
		`);
		await step({ click: "Cool" });
		expect(text()).toMatchInlineSnapshot(`
			"inter·punct (only owner, edited, owner used /panel):
			  ## Button 1 of 1
			  Gives @Cool to whoever presses it, and takes it back when they press it again.
			  [:cool: Cool]
			  [Change the text]
			  ⟨select: No emoji⟩
			  ⟨select: Color⟩
			  ⟨select: The role it gives⟩
			  [◀️ Earlier](off) [▶️ Later](off) [Remove] [Done]"
		`);
		await step({ select: ["wave"], placeholder: "No emoji" });
		expect(text()).toContain("[:wave: Cool]");
	});
});
