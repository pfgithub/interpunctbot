// The buttons the framework puts on its answers: a usage error's Help, a moved command's
// Open (its settings area), and Open a new one on a panel whose stored state is gone. Each
// opens its page privately for whoever presses it.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { idOf, layoutText } from "../harness/layout";
import { postsAnswering } from "../harness/conversation";
import type {
	FakeChannel,
	FakeMessage,
	FakeUser,
} from "../../sim/fake-discord";

describe("buttons on the framework's answers", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/** `user` sends `text`: the bot's answer. */
	async function answer(channel: FakeChannel, user: FakeUser, text: string) {
		await postsAnswering(t.discord, channel, user, text);
		return t.discord.botMessagesIn(channel).at(-1)!;
	}

	/** `user` presses `label` on `msg`: the private answer, as text. */
	async function press(msg: FakeMessage, user: FakeUser, label: string) {
		const r = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(msg, user, idOf(msg, label)),
		);
		expect(r.data.flags & 64).toBe(64);
		return t.discord.redact(
			r.data.components?.length
				? layoutText(r.data)
				: (r.data.content ?? ""),
		);
	}

	it("a usage error's Help button opens the command's help page", async () => {
		const s = setup();
		const err = await answer(s.general, s.member, "ip!remindme");
		expect(err.content).toContain("-# Usage: `ip!remindme <time>");
		expect(await press(err, s.member, "Help")).toContain("remindme");
	});

	it("a moved command's Open button opens its settings area, for those who can change it", async () => {
		const s = setup();
		const notice = await answer(s.general, s.member, "ip!givetext");
		expect(await press(notice, s.member, "Open Role buttons")).toContain(
			"**Manage Server**",
		);
		expect(await press(notice, s.owner, "Open Role buttons")).toContain(
			"## 🔘 A message with buttons",
		);
	});

	it("a panel whose stored state is gone offers Open a new one", async () => {
		const s = setup();
		const panel = await answer(s.general, s.owner, "ip!autoban");
		await t.bot.query("delete from elements");
		const gone = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(
				panel,
				s.owner,
				idOf(panel, "‹ All settings"),
			),
		);
		expect(t.discord.redact(gone.data.content ?? "")).toBe(
			"<:error:0> These buttons stopped working because nobody used them for 90 days. To get new ones, use </autoban:<id>>.",
		);
		// the answer is private: press its button as it was sent
		const answerMsg = { ...panel, components: gone.data.components };
		const opened = await press(answerMsg, s.owner, "Open a new one");
		expect(opened).toContain("Autoban");
	});
});
