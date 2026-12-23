// The panels feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

/** "a", "a and b", "a, b, and c" (format.list's way), for markdown; at least one */
function andList(items: readonly Text[]): Text {
	return items.reduce((list, item, i) => {
		if (items.length === 2) return md`${list} and ${item}`;
		return i === items.length - 1
			? md`${list}, and ${item}`
			: md`${list}, ${item}`;
	});
}

export const en = defineCatalog({
	/** the buttons guide page, /help/buttons (docs text) */
	page: {
		title: "Role buttons",
		summary: "Buttons that give members a role, and panels of buttons",
		short: `## Role buttons

{Interpunct} posts messages with buttons that members press to get a role, or that open a link.

### Post one
1. Check that {Interpunct} has Manage Roles and that its highest role is above the roles (Server Settings → Roles).
2. Run {Command|rolebuttons}. A builder opens that only you see, showing the message as it will look.
3. Choose roles in **Add role buttons**: each becomes a button named after it, with the server emoji of the same name if there is one.
4. Press **Write the text** for a line above the buttons, and **Add a link** for a link button. Press a button to change its text, emoji (any emoji: **Type an emoji…** takes one the menu doesn't list), color or role, move it, or remove it.
5. In **Options**, choose whether members pick only one of the roles, and whether the message has a **Choose roles** button.
6. Choose the channel in **Post in**, then press **Post**. **Go to the message** then jumps to it.

To change it later, right-click the message (on a phone, hold it), then **Apps** → **Edit role buttons**, and press **Save**. **Post a copy** posts it in another channel too.

{CmdSummary|rolebuttons}

### What members see
Pressing a role button gives or removes the role, and only the member who pressed it sees the answer: "You have @role now. Press the button again to take it off." When members pick only one of the roles, pressing one takes off the message's other roles.

**Choose roles** opens a menu only the member sees, with the message's roles and theirs already chosen: the roles they add are given, and the ones they leave out are taken off.

A role button keeps checking the member who posted it: it works only while they are in the server and can still give the role.

### Common problems
- "inter·punct can't give @role because it isn't below inter·punct's highest role." → move {Interpunct}'s role above that role in Server Settings → Roles.
- A member presses the button and gets "This button can't give @role anymore" → the member who posted it left or can no longer give the role. Open it with Edit buttons and press Save: the buttons then check you.
- A member presses the button and gets "inter·punct can't give @role: inter·punct needs Manage Roles, and its highest role must be above that role." → Give {Interpunct} Manage Roles, and move its role above that role in Server Settings → Roles.
- A member presses an older button and gets "Couldn't give you @role" → {Interpunct} has lost Manage Roles, or the role is now above {Interpunct}'s highest role.
- Posting says "You can't give people @role" → you need Manage Roles, and your highest role must be above every role the panel gives.
- To take a message down, delete it.
`,
	},
	/** what the old commands answer: "`what` in one place now: /rolebuttons`after`" */
	removed: {
		// prettier-ignore
		what: md`Role buttons are made`,
		// prettier-ignore
		after: md`, then **Add role buttons** and **Post**. To change one you posted, right-click it (on a phone, hold it), then **Apps** → **Edit role buttons**.`,
		/** the old editor's buttons; `panel` is /rolebuttons */
		editor: (panel: Text) =>
			md`The panel editor is ${panel} now. Its menu opens the panels you saved, and **Post** posts one. To change a message you posted, right-click it (on a phone, hold it), then **Apps** → **Edit role buttons**.`,
		/** `ip!panel` and /panel; `now` is /rolebuttons */
		renamed: (now: Text) =>
			md`Messages with role buttons are made in ${now}.`,
	},
	/** a panel command (a custom command that posts a saved panel) */
	send: {
		gone: (name: string) =>
			md`There's no saved panel named ${name} anymore. A moderator can delete the command that posts it.`,
		error: (error: Text) => md`Couldn't post the role buttons. ${error}`,
	},
	/** the posted buttons' answers (buttons.ts); `icon` is the error emoji */
	buttons: {
		errorGiving: (icon: Text, role: Text) =>
			md`${icon} Couldn't give you ${role}. inter·punct may have lost **Manage Roles**, or the role is above its highest role.`,
		errorRemoving: (icon: Text, role: Text) =>
			md`${icon} Couldn't take ${role} off. inter·punct may have lost **Manage Roles**, or the role is above its highest role.`,
		gave: (role: Text) =>
			md`You have ${role} now. Press the button again to take it off.`,
		tookOff: (role: Text) =>
			md`Took ${role} off. Press the button again to get it back.`,
		/** a button of a message whose members pick one of its roles */
		gaveInstead: (role: Text, others: Text) =>
			md`You have ${role} now, in place of ${others}. Press the button again to take it off.`,
		/** Choose roles: the private menu of the message's roles (role-picker.ts) */
		picker: {
			heading: (one: boolean) =>
				one
					? md`**Choose your role**\n-# You can have one of these.`
					: md`**Choose your roles**\n-# The ones you leave out are taken off.`,
			none: "None",
			gave: (roles: Text) => md`Gave you ${roles}.`,
			tookOff: (roles: Text) => md`Took ${roles} off.`,
			// prettier-ignore
			nothing: md`Nothing changed.`,
			// prettier-ignore
			noRoles: md`This message has no role buttons anymore.`,
		},
		senderLeft: (icon: Text, role: Text) =>
			md`${icon} This button can't give ${role} anymore, because the member who posted it has left the server.`,
		senderCant: (icon: Text, role: Text) =>
			md`${icon} This button can't give ${role} anymore, because the member who posted it can no longer give that role.`,
		botCant: (icon: Text, role: Text) =>
			md`${icon} inter·punct can't give ${role}. It needs **Manage Roles**, and its highest role must be above that role.`,
		/** why a panel's role button can't give its role */
		missing: (role: Text) =>
			md`${role} isn't a role on this server anymore.`,
		runner: (role: Text) =>
			md`You can't give people ${role}. You need **Manage Roles**, and your highest role must be above it.`,
		bot: (role: Text) =>
			md`inter·punct can't give people ${role}. It needs **Manage Roles**, and its highest role must be above it.`,
		/** a role with its name, in an error */
		roleNamed: (role: Text, name: Text) => md`${role} (@${name})`,
		// prettier-ignore
		cantGiveHere: md`This button can't give its role here. The role doesn't exist, or you or inter·punct can't give it.`,
		unsupported: "This button doesn't do anything yet.",
		// prettier-ignore
		expired: md`This question has expired.`,
	},
	/** what's wrong with a link button (stored-panel.ts) */
	problems: {
		// prettier-ignore
		noUrl: md`The button has no link.`,
		urlTooLong: (max: number) =>
			md`A link can have at most ${max} characters.`,
		// prettier-ignore
		invalidUrl: md`That isn't a link. A link starts with \`https://\` or \`http://\`.`,
		// prettier-ignore
		notHttp: md`A link must start with \`https://\` or \`http://\`.`,
	},
	/** Apps → Edit role buttons */
	posted: {
		// prettier-ignore
		notMine: md`That message isn't one of inter·punct's messages with buttons.`,
	},
	/** why the presser can't put a button giving a role on a message */
	cantUse: {
		// prettier-ignore
		everyone: md`@everyone can't be given with a button.`,
		// prettier-ignore
		deleted: md`That role was deleted.`,
		managed: (role: Text) =>
			md`${role} belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it.`,
		// prettier-ignore
		noPermission: md`You need the **Manage Roles** permission to make role buttons.`,
		notBelowYours: (role: Text) =>
			md`You can't give ${role} because it isn't below your highest role.`,
		// prettier-ignore
		botNoPermission: md`inter·punct needs the **Manage Roles** permission to give roles. Give it to inter·punct's role in Server Settings → Roles.`,
		notBelowMine: (role: Text) =>
			md`inter·punct can't give ${role} because it isn't below inter·punct's highest role. Drag inter·punct's role above it in Server Settings → Roles.`,
	},
	/** /rolebuttons' builder */
	builder: {
		description:
			"Post a message with buttons that give members roles or open links, or change one you posted.",
		// prettier-ignore
		nothingYet: md`Add a button or write some text first.`,
		// prettier-ignore
		tooManyParts: md`The design and the buttons are too many parts for one message. Make the design smaller, or take some buttons off.`,
		/** under the preview: roles chosen again */
		haveButtons: (roles: readonly Text[]) =>
			roles.length === 1
				? md`${andList(roles)} has a button already.`
				: md`${andList(roles)} have buttons already.`,
		textTooLong: (max: number) =>
			md`The text can have at most ${max} characters. For more, make it a design on the website.`,
		/** the text as typed is kept; Post and Save wait until it's fixed */
		textProblem: (problem: Text) =>
			md`${problem}\n-# The text stays as you typed it, and can't be posted until that's fixed.`,
		/** a link button's URL as typed is kept; Post and Save wait until it's fixed */
		linkProblem: (problem: Text) =>
			md`${problem}\n-# The button keeps the link as you typed it, and can't be posted until that's fixed.`,
		onlyFit: (max: number) =>
			md`Only ${max} buttons fit, so the design's last links were left out.`,
		// prettier-ignore
		linksJoined: md`The design's link buttons are with the other buttons now.`,
		// prettier-ignore
		panelDeleted: md`That panel was deleted.`,
		postedCopy: (channel: Text) => md`Posted a copy in ${channel}.`,
		// prettier-ignore
		saved: md`Saved.`,
		// prettier-ignore
		needsTextOrEmoji: md`A button needs text or an emoji.`,
		noRoomForChooser: (max: number) =>
			md`Only ${max} buttons fit. Take one off to add Choose roles.`,
		/** /settings */
		areaName: "Role buttons",
		areaAbout:
			"Post a message with buttons members press to get roles. To change one, right-click it (on a phone, hold it), then Apps → Edit role buttons.",
	},
	/** what the builder shows (builder-view.ts) */
	view: {
		postedIn: (channel: Text) =>
			md`Posted in ${channel}. **Save** changes it there.`,
		// prettier-ignore
		howItWorks: md`Members press a role's button to get it, and again to take it off.`,
		// prettier-ignore
		howItWorksOne: md`Members press a role's button to get it in place of the others, and again to take it off.`,
		/** the options menu */
		options: "Options",
		oneOption: "Members pick one of the roles",
		oneOptionAbout: "A role button takes off the message's other roles",
		chooserOption: "A Choose roles button",
		chooserOptionAbout: "Opens a private menu of the roles to choose from",
		/** the Choose roles button's text, as posted */
		chooseRolesButton: "Choose roles",
		/** a link button to the posted message */
		goToMessage: "Go to the message",
		/** above the preview: the area's name, and how it works or where it's posted */
		heading: (where: Text, buttons: boolean) =>
			buttons
				? md`## 🔘 Role buttons\n-# ${where} Press a button to change it.`
				: md`## 🔘 Role buttons\n-# ${where}`,
		design: (text: Text) =>
			md`-# ✨ A design from the website. It shows in full once posted.\n${text}`,
		// prettier-ignore
		noText: md`-# No text yet. **Write the text** puts a line above the buttons.`,
		writeText: "Write the text",
		addLink: "Add a link",
		addRoles: "Add role buttons",
		openSaved: "Or open a saved panel",
		serversPanel: "The server's",
		yoursPanel: "Yours",
		postCopyIn: "Post a copy in",
		postIn: "Post in",
		save: "Save",
		postCopy: "Post a copy",
		post: "Post",
		/** a button's page: what it does */
		gives: (role: Text) =>
			md`Gives ${role} to whoever presses it, and takes it back when they press it again.`,
		givesOne: (role: Text) =>
			md`Gives ${role} to whoever presses it in place of the message's other roles, and takes it back when they press it again.`,
		// prettier-ignore
		opensChooser: md`Opens a private menu of the message's roles, where members choose theirs.`,
		// prettier-ignore
		chooseRole: md`Choose the role it gives.`,
		opens: (url: Text) => md`Opens ${url}.`,
		// prettier-ignore
		opensLink: md`Opens a link.`,
		// prettier-ignore
		doesNothing: md`Does nothing when pressed.`,
		// prettier-ignore
		doesOther: md`Does something inter·punct can't change here.`,
		buttonPage: (n: number, of: number, does: Text) =>
			md`## Button ${n} of ${of}\n${does}`,
		changeText: "Change the text",
		changeLink: "Change the link",
		noEmoji: "No emoji",
		color: "Color",
		colors: {
			secondary: "Grey",
			primary: "Blurple",
			accept: "Green",
			deny: "Red",
		},
		roleItGives: "The role it gives",
		earlier: "Earlier",
		later: "Later",
		remove: "Remove",
		done: "Done",
		/** the text form */
		textTitle: "The message's text",
		text: "Text",
		textAbout:
			"Shown above the buttons. Markdown works. Or a design code from the website.",
		/** the text form's example, as its placeholder and in its design hint */
		exampleText: "Pick the games you play to see their channels.",
		/** the link forms */
		linkTitle: "The button's link",
		newLinkTitle: "A link button",
		labelSample: "Rules",
		link: "Link",
		linkSample: "https://",
		/** the button text form */
		labelTitle: "The button's text",
		labelAbout: "Empty is fine when it has an emoji.",
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		panels: typeof en;
	}
}
