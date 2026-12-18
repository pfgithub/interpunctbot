# UX style, short

1. **Jobs first.** Redesign for the common jobs, and keep them as quick as before or quicker. Count phone taps before and after.
2. **One way to do each thing.** A redesign replaces the old commands. An old text command stays only as a notice that says where the job moved, old slash commands are removed.
3. **`/settings` is home for setup.** Each area is a panel page reached from it, and the area's own command is a shortcut to that page.
4. **Panels change in place.** A press updates the same message, every page has a way back, and nothing ends in a dead end.
5. **Cards.** Each item is a container: a short description, its Edit button, and an accent with the state also written in words (green on, orange needs fixing, grey off).
6. **Plain text or cards.** A single line is plain text. Anything with structure is a v2 layout, with `##` headings and `-#` for small print.
7. **Bulk first.** Selects take many channels, roles or members at once, show the current values, and are never "type the name".
8. **Text goes in modals.** Any form that takes a message also takes a design code from the editor, and the bot's own parts are blocks you can place anywhere.
9. **Private unless others need it.** Panels, help, errors and denials are private. Things for the channel are public. Someone else's press gets a private answer and changes nothing. Text commands can't answer privately, so their answers are public.
10. **Undo, not questions.** Act at once and offer the undo. Ask only when there is no undo, with a red card that names the act on its button, or a modal where one suits the question. Every ask has "Don't ask again", so a member who repeats the act (purge) turns the question off for good.
11. **Errors say what happened and what to do.** Name the missing permission and the action. Internal errors include a code.
12. **Plain words.** The bot never says "I", "me" or "my": it names itself inter·punct, or leaves itself out where the subject is clear ("Couldn't post in #general."). It uses server, channel and member, writes short sentences in sentence case, and puts emoji next to words, never in place of them (except in games). It leaves out what the screen already says, and joins no clauses with colons or semicolons (`plans/wording-review.md`).
13. **The framework names commands.** A reply never writes a command's name by hand: the framework uses the slash mention whenever it can, and arrows for menu paths.
14. **Long things.** Lists page at 5 cards. Empty lists start the setup. Text that doesn't fit one message links to the website.
15. **One source for help.** Discord shows the short part and the website shows the rest, both from the same entry, with a test that catches drift.
16. **Buttons, not reactions,** for new controls. Mentions don't ping unless someone has to act.
