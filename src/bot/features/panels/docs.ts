// The buttons guide page, /help/buttons (DG markup until Phase 5).

import type { DocsPage } from "../../framework";

export const buttonsPage: DocsPage = {
	path: "/help/buttons",
	title: "Buttons",
	summary: "Buttons that give members a role, and panels of buttons",
	body: `{Title|Buttons}

{Interpunct} posts buttons that members press to get a role, and lets you build panels: a message with your own text and buttons that give roles or open links.

{Heading|Post a single role button}
1. Check that {Interpunct} has Manage Roles and that its highest role is above the role (Server Settings → Roles).
2. In the channel, run {Command|grantrolebtn} with the button's text and the role. You need Manage Server (or the bot manager role) and Manage Roles.
3. Members press the button to get the role, and press it again to remove it.

{Heading|Build a panel}
1. Run {Command|newpanel}. {Interpunct} posts an editor that only you can use.
2. Press Edit next to Content to write the message, and Edit next to Buttons to add buttons. For each button, set its text, emoji, color and action: Nothing, Role or Link.
3. For a role button, press Role, then Edit, and choose the role.
4. Press Save Panel, then Save to Server (needs Manage Server or the bot manager role) or Save for Yourself, and name it.
5. Press Send: the editor message turns into the panel.
Later, {Command|sendpanel} sends a saved panel again, and {Command|editpanel} opens one to change it.

{CmdSummary|grantrolebtn}
{CmdSummary|newpanel}
{CmdSummary|editpanel}
{CmdSummary|sendpanel}

{Heading|What members see}
Pressing a role button gives or removes the role, and only the member who pressed it sees the answer: "Given role @role. Press the button again to undo."

A role button keeps checking the member who posted it: it works only while they are in the server and can still give the role.

{Heading|Common problems}
- "I can't give that role: it isn't below my highest role." → move {Interpunct}'s role above that role in Server Settings → Roles.
- A member presses the button and gets "This button can't give @role any more" → the member who posted it left or can no longer give the role. Post the button or panel again.
- A member presses the button and gets "I can't give @role: I need Manage Roles, and my highest role must be above it." → Give {Interpunct} Manage Roles, and move its role above that role in Server Settings → Roles.
- A member presses an older button and gets "There was an error giving you the role" → {Interpunct} has lost Manage Roles, or the role is now above {Interpunct}'s highest role.
- Sending a panel says "You do not have permission to give people @role" → you need Manage Roles, and your highest role must be above every role the panel gives.
- "Fun is not allowed on this server." → the panel commands are off because fun is turned off. An admin can turn it back on with {Command|fun}.
- To take a button or panel down, delete its message. Saved panels can't be deleted yet.
`,
};
