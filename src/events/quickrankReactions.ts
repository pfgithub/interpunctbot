import * as Discord from "discord.js";
import client from "../../bot";
import { messages } from "../../messages";
import type Database from "../Database";
import { memberCanManageRole, handleReactions } from "../Info";
import { pingUsers } from "../mentions";
import { createTimer } from "../commands/fun/helpers";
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

	const roleIDs = [hndlr.role];
	let rank = false;

	const timer = createTimer([
		60 * 1000,
		async () => {
			// timer over.
		},
	]);

	if (msg.partial) msg = await msg.fetch();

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

	let member = await msg.guild?.members.fetch(msg.author);
	if (!member) {
		await channel.send({
			content:
				reactor.toString() +
				", Member " +
				msg.author.toString() +
				" not found. Are they still on the server?",
			allowedMentions: pingUsers(reactor.id),
		});
		return true;
	}
	if (member.id === client.user!.id) {
		// oop
		// check if in ticket
		const ticket_info = await db.getTicket();

		if (
			(reaction.message.channel as Discord.TextChannel).parentId ===
			ticket_info.main.category
		) {
			const topic = (reaction.message.channel as Discord.TextChannel)
				.topic;

			if (topic) {
				const ticket_user = /\d+/.exec(topic);
				if (ticket_user) {
					member = await msg.guild?.members.fetch(ticket_user[0]);

					if (!member) {
						await channel.send({
							content:
								reactor.toString() +
								", Member " +
								msg.author.toString() +
								" not found. Are they still on the server?",
							allowedMentions: pingUsers(reactor.id),
						});
						return true;
					}
				}
			}
		}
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

export { rankingMessageReactionAdd };
