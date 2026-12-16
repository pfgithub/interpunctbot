// The buttons guide page, /help/buttons (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/buttons",
		panel: "rolebuttons",
		title: "Buttons",
		summary: "Buttons that give members a role, and panels of buttons",
		short: `{Title|Buttons}

{Interpunct} posts messages with buttons that members press to get a role, or that open a link.

{Heading|Post one}
1. Check that {Interpunct} has Manage Roles and that its highest role is above the roles (Server Settings → Roles).
2. Run {Command|panel}. A builder opens that only you see, showing the message as it will look.
3. Choose roles in **Add role buttons**: each becomes a button named after it, with the server emoji of the same name if there is one.
4. Press **Write the text** for a line above the buttons, and **Add a link** for a link button. Press a button to change its text, emoji, color or role, move it, or remove it.
5. Choose the channel in **Post in**, then press **Post**.

To change it later, right-click the message (or long-press it), then Apps → interpunct → **Edit buttons**, and press **Save**. **Post a copy** posts it in another channel too.

{CmdSummary|panel}

{Heading|What members see}
Pressing a role button gives or removes the role, and only the member who pressed it sees the answer: "You have @role now. Press the button again to take it off."

A role button keeps checking the member who posted it: it works only while they are in the server and can still give the role.

{Heading|Common problems}
- "I can't give that role: it isn't below my highest role." → move {Interpunct}'s role above that role in Server Settings → Roles.
- A member presses the button and gets "This button can't give @role any more" → the member who posted it left or can no longer give the role. Open it with Edit buttons and press Save: the buttons then check you.
- A member presses the button and gets "I can't give @role: I need Manage Roles, and my highest role must be above it." → Give {Interpunct} Manage Roles, and move its role above that role in Server Settings → Roles.
- A member presses an older button and gets "There was an error giving you the role" → {Interpunct} has lost Manage Roles, or the role is now above {Interpunct}'s highest role.
- Posting says "You do not have permission to give people @role" → you need Manage Roles, and your highest role must be above every role the panel gives.
- To take a message down, delete it.
`,
	}),
];
