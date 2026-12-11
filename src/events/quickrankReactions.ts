import * as Discord from "discord.js";
import client from "../../bot";
import { messages } from "../../messages";
import type Database from "../Database";
import { memberCanManageRole, handleReactions } from "../Info";
import { pingUsers } from "../mentions";
import { createTimer } from "../lib/timer";
import { findAllProvidedRoles, getRankSuccessMessage } from "../commands/role";

const ignoreReactionsOnFrom = new Set<string>();

async function rankingMessageReactionAdd(
	reaction: Discord.MessageReaction,
	user: Discord.User | Discord.PartialUser,
	db: Database,
): Promise<boolean> {
	let msg = reaction.message;
	if (!msg.guild) return false;

	const reactor = msg.guild.members.resolve(user.id);
	if (!reactor) {
		return false;
	}

	// now there needs to be some filtering system or something
	// to ignore most reactions
	if (reaction.emoji instanceof Discord.ReactionEmoji) {
		return false;
	}

	const irfKey = msg.guild.id + "|" + msg.id + "|" + user.id;
	if (ignoreReactionsOnFrom.has(irfKey)) return false;
	ignoreReactionsOnFrom.add(irfKey);

	const qr = await db.getQuickrank();

	const isManager = qr.managerRole && reactor.roles.cache.has(qr.managerRole);
	if (!(isManager || reactor.permissions.has("ManageRoles"))) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false; // bad person
	}

	const hndlr = qr.emojiAlias[reaction.emoji.id];
	if (!hndlr) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false;
	}
	// guild text channels always are; this narrows the type for the replies below
	const channel = msg.channel;
	if (!channel.isSendable()) {
		ignoreReactionsOnFrom.delete(irfKey);
		return false;
	}

	if (msg.partial) msg = await msg.fetch();

	// The bot's own message ranks the member of the ticket it's in (the ticket's header);
	// elsewhere it ranks nobody.
	let targetId = msg.author.id;
	if (targetId === client.user!.id) {
		const ticketMember = await ticketMemberOf(msg, db);
		if (!ticketMember) {
			ignoreReactionsOnFrom.delete(irfKey);
			return false;
		}
		targetId = ticketMember;
	}

	const roleIDs = [hndlr.role];
	let rank = false;

	const timer = createTimer([
		60 * 1000,
		async () => {
			// timer over.
		},
	]);

	const huser = user;
	const rxnh = handleReactions(msg, async (gotrx, gotuser) => {
		if (huser.id !== gotuser.id) return;
		const gotmsg = gotrx.message;
		if (!gotmsg.guild) {
			return;
		}
		const gotusr = gotmsg.guild.members.resolve(gotuser);
		if (!gotusr) {
			return;
		}
		if (gotrx.emoji instanceof Discord.ReactionEmoji) {
			if (gotrx.emoji.name === "✅") {
				rank = true;
				timer.end();
				return;
			}
			return;
		}

		const gothndlr = qr.emojiAlias[gotrx.emoji.id];
		if (!gothndlr) {
			return;
		}

		roleIDs.push(gothndlr.role);
	});

	const myreaxn = await msg.react("✅");

	await timer.over();
	rxnh.end();

	ignoreReactionsOnFrom.delete(irfKey);

	const guild = msg.guild!;

	if (!rank) {
		await myreaxn.remove();
		return true;
	}

	const member = await guild.members.fetch(targetId).catch(() => undefined);
	if (!member) {
		await channel.send({
			content:
				reactor.toString() +
				", Member <@" +
				targetId +
				"> not found. Are they still on the server?",
			allowedMentions: pingUsers(reactor.id),
		});
		return true;
	}

	const rolesToGive: Discord.Role[] = [];
	const rolesAlreadyGiven: Discord.Role[] = [];

	const allRoleIDsToGive = findAllProvidedRoles(roleIDs, qr);
	for (const roleID of allRoleIDsToGive) {
		const role = guild.roles.resolve(roleID);
		if (!role) {
			await channel.send({
				content: reactor.toString() + ", :x: Role not found.",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO simplified info things for sending successes and failures to channels but that can specify a user to reply to
			return true;
		}
		if (member.roles.cache.has(roleID)) {
			rolesAlreadyGiven.push(role);
			continue;
		}
		rolesToGive.push(role);

		if (!memberCanManageRole(reactor, role) && !isManager) {
			await channel.send({
				content:
					reactor.toString() +
					", :x: You do not have permission to manage " +
					messages.role(role) +
					".",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO info.docs^^
			return true;
		}

		if (!memberCanManageRole(await guild.members.fetchMe(), role)) {
			await channel.send({
				content:
					reactor.toString() +
					", :x: I do not have permission to manage " +
					messages.role(role) +
					".",
				allowedMentions: pingUsers(reactor.id),
			}); // TODO info.docs^^
			return true;
		}
	}

	// if (!(await permTheyCanManageRole(reactor, role))) return;
	// if (!(await permWeCanManageRole(reactor, role))) return;

	const reason =
		"Given by " + reactor.toString() + " (" + reactor.displayName + ")";
	await member.roles.add(rolesToGive, reason);

	await channel.send(
		getRankSuccessMessage(
			reactor,
			member,
			rolesToGive,
			rolesAlreadyGiven,
			roleIDs,
		),
	);

	// if(msg.reactions.has("546938940389589002") && msg.reactions.get(546938940389589002).users.contains(user)) // incase they uncheck
	return true;
}

/** The member whose ticket the message is in: the first number in the ticket's topic. */
async function ticketMemberOf(
	msg: Discord.Message,
	db: Database,
): Promise<string | undefined> {
	const ticket = await db.getTicket();
	const channel = msg.channel as Discord.TextChannel;
	if (channel.parentId !== ticket.main.category || !channel.topic)
		return undefined;
	return /\d+/.exec(channel.topic)?.[0];
}

export { rankingMessageReactionAdd };
