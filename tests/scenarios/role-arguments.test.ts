// Role arguments typed by name: exact names win, then the nearest fuzzy match. The emoji
// commands take a role, so they are the commands these tests use.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { replyTo } from "../harness/conversation";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

describe("role arguments by name", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const channel = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner };
	}

	const cmd = (s: { channel: FakeChannel }, user: FakeUser, text: string) =>
		replyTo(t.discord, s.channel, user, text);

	function roleSetup() {
		const s = setup();
		for (const name of [
			"Gold Pot",
			"Golden",
			"Moderator",
			"Mod",
			"Verified",
			"Unverified",
			"sub-10",
			"sub-15",
			"Administrator",
			"Event Pings",
			"Supporters of the Very Long Role Name Club",
		])
			s.guild.addRole(name);
		const emoji = t.discord.addEmoji(s.guild, "pog");
		return { ...s, emoji: `<:pog:${emoji.id}>` };
	}

	it("an exact name (any case, optional @) wins; otherwise a fuzzy match, nearest the start of the name", async () => {
		const s = roleSetup();
		const results: string[] = [];
		for (const query of [
			"mod",
			"@golden",
			"moderater",
			"modrator",
			"gold",
			"verif",
			"unverifed",
			"sub10",
			"sub-1",
			"admin",
			"admn",
			"pings",
			"evnt",
			"xyz",
			"an extremely long role name over thirty-two characters",
			"very long role",
			"supporters of the very long role name clob",
			// 32+ characters, not from the start
			"ers of the very long role name club",
		]) {
			const reply = await cmd(
				s,
				s.owner,
				`ip!emoji restrict ${s.emoji} ${query}`,
			);
			const similar = /names similar to .*\n> (.*)/.exec(reply);
			// the role restrict added, by name (the reply mentions it)
			const added = /Role <@&<role:(.*)>> added/.exec(reply)?.[1];
			results.push(
				query +
					" → " +
					(added !== undefined
						? "@" + added
						: similar
							? "several: " + similar[1]
							: /I can\\?'t find that role/.test(reply)
								? "not found"
								: reply),
			);
		}
		expect(results).toMatchInlineSnapshot(`
			[
			  "mod → @Mod",
			  "@golden → @Golden",
			  "moderater → @Moderator",
			  "modrator → @Moderator",
			  "gold → several: @Golden (\`<role:Golden>\`), @Gold Pot (\`<role:Gold Pot>\`)",
			  "verif → several: @Unverified (\`<role:Unverified>\`), @Verified (\`<role:Verified>\`)",
			  "unverifed → @Unverified",
			  "sub10 → @sub-10",
			  "sub-1 → several: @sub-15 (\`<role:sub-15>\`), @sub-10 (\`<role:sub-10>\`)",
			  "admin → @Administrator",
			  "admn → not found",
			  "pings → @Event Pings",
			  "evnt → not found",
			  "xyz → not found",
			  "an extremely long role name over thirty-two characters → not found",
			  "very long role → @Supporters of the Very Long Role Name Club",
			  "supporters of the very long role name clob → @Supporters of the Very Long Role Name Club",
			  "ers of the very long role name club → @Supporters of the Very Long Role Name Club",
			]
		`);
	});

	it("several fuzzy matches say that more than one role matches", async () => {
		const s = roleSetup();
		const reply = await cmd(
			s,
			s.owner,
			`ip!emoji restrict ${s.emoji} gold`,
		);
		expect(reply).toMatch(
			/similar to gold[\s\S]*More than one role matches that/,
		);
		// not the wording for several roles with the exact name
		expect(reply).not.toMatch(/roles named gold/);
	});
});
