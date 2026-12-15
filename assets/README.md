# assets

Source art for the bot's emojis. Nothing here is read by the bot or the build: the bot uploads the pictures in `config/emojis/images` as its application's emojis (`src/bot/app-emojis.ts`), and those pictures are made from this art.

| path                | what                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `checkers/`         | the checkers board emojis (tiles, pieces, selection arrows, row and column labels)                    |
| `checkers.afdesign` | their Affinity Designer source                                                                        |
| `paper-soccer/`     | the paper soccer layers (`ball.ase` is the Aseprite source of `ball.png`); every board emoji is a mix |

To change an emoji: edit the art, export it into `config/emojis/images` under a new name, and use that name in the code (`emoji("name")`); the bot uploads it at its next start.
