// The fun feature's docs pages that aren't a command's: the fun overview and the cube
// tutorial behind the cube command. DG markup until Phase 5.

import type { DocsPage } from "../../framework";

const page = (
	path: string,
	title: string,
	summary: string,
	body: string,
): DocsPage => ({ path, title, summary, body });

export const funPages: DocsPage[] = [
	page(
		"/help/fun",
		"Fun",
		"Reminders, minesweeper and other small commands",
		`{Title|Fun}

{Interpunct} has small commands for your members: some useful, like reminders, and some just for fun. For games, see {LinkDocs|/help/games}.

{Heading|Turning fun off}
Fun commands and games are on by default. To turn them off for the whole server:
1. Open {Command|settings}, then General, and press Turn off beside Fun commands and games. You need Manage Server or the bot manager role.
2. Members who use a fun command or a game now get "Fun commands and games are turned off on this server. …"
3. Press Turn on there to turn them back on.

{Heading|Useful}
{CmdSummary|remindme}
{CmdSummary|members}
{CmdSummary|userinfo}
{CmdSummary|time}
{CmdSummary|calculator}
{CmdSummary|stats}

{Heading|Messages}
{CmdSummary|sendmsg}
{CmdSummary|editmsg}
{CmdSummary|viewmsgsource}
Right-click (or tap and hold) a message, then Apps → interpunct, to edit one of {Interpunct}'s messages or view a message's source.

{Heading|Just for fun}
{CmdSummary|ping}
{CmdSummary|needle}
{CmdSummary|bubblewrap}
{CmdSummary|minesweeper}
{CmdSummary|inspirobot}
{CmdSummary|award}
{CmdSummary|color}
{CmdSummary|tiny}
{CmdSummary|small}

{Heading|Common problems}
- "Fun commands and games are turned off on this server." → Ask an admin to turn fun on in {Command|settings} → General.
- A reminder never arrived: {Interpunct} sends reminders by DM, so you need DMs from server members allowed in a server you share with {Interpunct}.`,
	),
	page(
		"/help/tutorial",
		"Tutorials",
		"Tutorials",
		`{Title|Tutorials}
{LinkSummary|/help/tutorial/cube}`,
	),

	page(
		"/help/tutorial/cube",
		"cube",
		"making a cube in blender",
		`{Title|Making a cube in blender}
Making cubes in blender is easy and fun!

{Screenshot|https://i.imgur.com/HXoUOPN.png}

Start by downloading and installing blender (any version above 2.8). Open blender and create a new project. Next, switch to the cycles renderer.

{Screenshot|https://i.imgur.com/ukrXL1F.png}

Now it's time to modify your cube. Select your cube and navigate to the materials tab.

{Screenshot|https://i.imgur.com/0qMb8cO.png}

Try changing around some of the settings. You will notice that nothing changes. This is because your cube is being rendered in solid mode. To view the real material, switch to rendered mode.

{Screenshot|https://i.imgur.com/VLMgLkF.png}

Now you can see the cube and material changes, but everything will be noisy. If you get tired of the noise, you can switch back to solid mode.

It's time to make a floor. Click the add button and select mesh > cube to add another cube or plane.

{Screenshot|https://i.imgur.com/bmkiRGL.png}

Move and resize this cube into a floor using the tools on the side.

{Screenshot|https://i.imgur.com/5ouoDNF.png}

Congratulations, you have completed the tutorial. All that is left now is to render your cube by pressing F12. To preview how it will look before rendering, press Numpad0.

{Screenshot|https://i.imgur.com/KnYCPJW.png}

Looking a bit noisy? Enable denoise in the Layer Properties tab. Taking too long? Decrease the resolution in the Output Properties tab.`,
	),
];
