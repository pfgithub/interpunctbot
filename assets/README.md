# assets

Source art for the bot's custom emojis. Nothing here is read by the bot or the build: the bot uses the emojis uploaded from it, by id (`config/emojis/papersoccer.json`, and the ids in `src/commands/fun/gamelib/checkers.ts`).

| path                | what                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `checkers/`         | the checkers board emojis (tiles, pieces, selection arrows, row and column labels, reaction letters)  |
| `checkers.afdesign` | their Affinity Designer source                                                                        |
| `paper-soccer/`     | the paper soccer layers (`ball.ase` is the Aseprite source of `ball.png`); every board emoji is a mix |
| `emojis/emoji.png`  | an "EMOJI" picture, not referenced anywhere                                                           |

To change an emoji: edit the art, upload it as an emoji (the bot's emoji servers), and put the new id where the bot reads it.
