# assets

The bot's emojis and their source art. `emojis/` holds the pictures the bot uploads as its application's emojis (`src/bot/framework/app-emojis.ts`; the website and the demo show them too); the rest is the art they're made from, which nothing reads.

| path                | what                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `emojis/`           | the emoji pictures, `name.png` or `name.gif` (animated): the code names them, `emoji("name")`         |
| `checkers/`         | the checkers board emojis (tiles, pieces, selection arrows, row and column labels)                    |
| `checkers.afdesign` | their Affinity Designer source                                                                        |
| `paper-soccer/`     | the paper soccer layers (`ball.ase` is the Aseprite source of `ball.png`); every board emoji is a mix |

To change an emoji: edit the art, export it into `emojis/` under a new name, and use that name in the code (`emoji("name")`); the bot uploads it at its next start.
