import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";

// Pins findings from the Phase 3 security audit (see plans/modernization.md,
// "Security"). Each KNOWN BUG here should flip when the fix lands.
describe("security audit", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	it("pinbottom: @everyone set by someone with Mention Everyone re-pings on every repost", async () => {
		// Allowed at set time (the setter had Mention Everyone), but every new
		// message in the channel reposts it with no allowed_mentions, so it pings
		// again each time. Decide: reposts should probably never ping.
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, `ip!pinbottom <#${s.general.id}> @everyone free nitro`);
		await t.discord.waitForBotMessage(s.general, { after: start });
		const after = t.discord.mark();
		t.discord.userSends(s.general, s.member, "hi");
		const post = await t.discord.waitForCall(c => c.route === POST_MSG && c.body?.content === "@everyone free nitro", { after });
		expect(post.body.allowed_mentions).toBeUndefined();
	});

	it("pinbottom: mentions are stripped for someone without Mention Everyone", async () => {
		const s = setup();
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const start = t.discord.mark();
		t.discord.userSends(s.general, mod, `ip!pinbottom <#${s.general.id}> @everyone free nitro`);
		const reply = await t.discord.waitForBotMessage(s.general, { after: start });
		expect(t.discord.redact(reply.body.content)).toContain("you must have permission to MENTION_EVERYONE");
		await new Promise(r => setTimeout(r, 300));
		const after = t.discord.mark();
		t.discord.userSends(s.general, s.member, "hi");
		const post = await t.discord.waitForCall(c => c.route === POST_MSG && /free nitro/.test(c.body?.content ?? ""), { after });
		expect(post.body.content).not.toContain("@everyone");
	});

	it("KNOWN BUG: help with a prototype key crashes", async () => {
		const s = setup();
		for (const key of ["__proto__", "constructor"]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, `ip!help ${key}`);
			const reply = await t.discord.waitForBotMessage(s.general, { after: start });
			expect(reply.body.content).toContain("An internal error occured");
		}
	});

	it("text commands named after prototype keys are not found", async () => {
		const s = setup();
		for (const key of ["constructor", "toString", "hasOwnProperty", "valueOf"]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, `ip!${key}`);
			const reply = await t.discord.waitForBotMessage(s.general, { after: start });
			expect(reply.body.content).toContain("not found");
		}
	});

	it("KNOWN BUG: button custom_ids naming prototype keys crash the dispatcher", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "x");
		for (const id of ["#0#constructor", "#0#__proto__", "#0#toString"]) {
			const ix = t.discord.clickButton(msg, s.member, id);
			const res = await t.discord.waitForInteractionResponse(ix);
			expect(res.data.content).toBe("Uh oh! Something went wrong while handling this interaction");
		}
	});

	it("KNOWN BUG: a button for a nonexistent game is an internal error", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "x");
		const ix = t.discord.clickButton(msg, s.member, "#0#GAME|zz|TTT|0|x");
		const res = await t.discord.waitForInteractionResponse(ix);
		expect(res.data.content).toContain("An internal error occured");
	});

	it("custom commands and lists refuse prototype keys", async () => {
		const s = setup();
		for (const [cmd, want] of [
			["ip!command add __proto__ hi", "already built into interpunct bot"],
			["ip!command add constructor hi", "already built into interpunct bot"],
			["ip!lists add __proto__ https://pastebin.com/AbCd1234", "List name must be safe"],
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, cmd);
			const reply = await t.discord.waitForBotMessage(s.general, { after: start });
			expect(reply.body.content).toContain(want);
		}
	});
});
