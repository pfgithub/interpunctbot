# Wording review

Every message the bot sends is gone through once, area by area, to cut what doesn't need
saying and to reword what's left. The owner approves each change in string review
(`plans/string-review.md`); this file holds the rules, the areas still to do, and why each
proposed change was made.

To do: the areas below, one at a time. Tickets is the pilot: its rules may change once the
owner has reviewed it.

## Reviewing an area

1. Look at each message as it shows on screen (string review, or the demo flows), not at its
   catalog line alone: whether a sentence is needed depends on the heading, buttons, select
   placeholders and the message before it.
2. Cut first, then reword what's left (the rules below).
3. Change the catalog, then the tests, flows and docs quotes that check the old text.
4. Add a line per changed string under the area below: its key and the rule it broke. A
   string taken out entirely is listed too, since string review can't show it.
5. The owner reviews with `npm run strings:review -- --since <commit before the change>`:
   each string changed since then shows its old code and the reason from here, with **Put
   back** to restore the old code. Once the area is reviewed, its section is removed.

## What to leave out

Ask of each sentence, in order:

1. **Would the reader act differently without it?** If not, cut it.
2. **Does the screen already say it?** A heading, a button's label, a select's placeholder
   or its options. "When the member never writes." under **Close tickets nobody wrote in**
   says the heading again.
3. **Is it how the bot works inside, or how things used to be?** "as set up before the
   button", "Discord now expires attachment links". Keep only what the reader does
   differently because of it.
4. **Is it telling them to do the obvious?** "Shorten it." after "That's too long", "Close
   it with its Close button."
5. **Could two messages or sentences be one?** A reply that says what happened and then
   what the panel already shows.

## How to word what's left

- **One idea per sentence.** No colons or semicolons joining two clauses: "The category is
  full: Discord allows 50 channels…" is two sentences. A colon before a list, a mention or
  a value is fine ("Your ticket is open: #ticket-bob.").
- **No orders tacked on the end.** "To use only the button, stop it." The button beside it
  says what it does.
- **Say what "it", "that" and "its" mean** when the sentence before isn't right there.
  "Its channel is deleted after a while" under a heading leaves the reader to work out
  whose channel.
- **Not squeezed.** "as set up before the button", "Empty: no question." read as notes.
  Write the sentence a person would say.
- **Exact, not vague.** "after a while", "certain words", "meanwhile": give the value or the
  thing, or cut the phrase.
- **No filler.** "too", "still", "already", "at once" when they add nothing; "There was an
  error …ing" for "Couldn't …"; hedges ("Maybe … is missing permissions?").
- **Errors say what happened and what to do** (`plans/ux-style.md` 11), once, and only the
  part the reader can do: a member can't choose a ticket category, so their error doesn't
  name `/ticket`.

### Examples

| Before                                                                                                                 | After                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| That's too long: a message holds 2000 characters, and this one comes to 2623. Shorten it.                              | This message is 2623 characters long. The limit is 2000.                                                  |
| Ban members who join with certain words in their name: the list of words, to add or remove some.                       | Bans anyone who joins with one of these words in their name. Add or remove words here.                    |
| Reacting to [a message](<>) in #help opens a ticket too, as set up before the button. To use only the button, stop it. | Reacting to `https://discord.com/channels/…` also opens a ticket (Discord shows the link as its channel). |
| Its channel is deleted after a while; what's written meanwhile still goes to the transcripts.                          | (cut: the select under it says when the channel is deleted)                                               |
| Pick a game. For a two-player game, pick who to play against, or leave that empty so anyone can join.                  | Choose a game. For two-player games, choose an opponent, or leave the opponent blank to let anyone join.  |

## Areas

To do, in this order: framework (errors, permissions, arguments), welcome, autodelete,
autoban, quickrank, panels, msgtools, settings, logging, custom-commands, channels,
pinbottom, emoji, styles, games, fun, speedrun, debug, help.

### Tickets (proposed, waiting for review)

- `tickets.removed.logs`: rule 3, why logs went away (Discord's links) is history.
- `tickets.close.deleteFailed`: "There was an error …ing", and a hedge as a question; now names the permission to check.
- `tickets.close.closeFailed`: "There was an error …ing".
- `tickets.close.creatorCantClose`: "cannot" and "after sending messages" for plain words.
- `tickets.messages.alreadyOpen`: "Your" was capitalised after a comma.
- `tickets.messages.defaultWelcome`: the comma before "and" split one idea.
- `tickets.messages.copied`: "A copy of each message here goes to" for the plain verb.
- `tickets.create.notSetUp`: the member can't use the setup guide; the link is cut.
- `tickets.create.full`: rule 3 and errors: a member can't choose a category, and Discord's limit doesn't change what they do. It no longer names /ticket.
- `tickets.create.openAlready`: word order ("open already").
- `tickets.category.deleted`: a colon joined two sentences.
- `tickets.disable.offNow`: taken out. "To set them up again, use /ticket" told the admin the obvious; turning off now says `tickets.disable.off`, "Tickets are off."
- `tickets.forms.question.description`: semicolon; "Empty: no question." is a note.
- `tickets.forms.post.text`: the colon explained "ticket" to members; the sentence now just says what the button opens.
- `tickets.forms.post.channelMoves`: "it changes in place" left "it" to guess.
- `tickets.panel.description`: it described the panel instead of what tickets are.
- `tickets.panel.fixCategory`: a colon joined two clauses.
- `tickets.panel.almostReady`: "where members ask for help" is what Post the button's form asks.
- `tickets.panel.categoryHeading`: who can see a ticket is said by the category's warnings when it's wrong; what's left is that tickets go in it.
- `tickets.panel.makeCategory`, `tickets.panel.makeTranscripts`: a question, then a colon; the Make one button beside it says the rest.
- `tickets.panel.autocloseHeading`: its small print said the heading again (rule 2).
- `tickets.panel.closingHeading`: its small print said what the select under it shows (rule 2), joined with a semicolon.
- `tickets.panel.dmOnCloseAbout`: "with who closed it": the DM itself shows it.
- `tickets.panel.welcomeKept`: "Saved as you wrote it, but … until" folded three ideas into one.
- `tickets.panel.noQuestion`: "the ticket opens at once" says what no question means.
- `tickets.panel.invitation`, `tickets.panel.invitationStopped`: history ("as set up before the button"), "too" and an order whose "it" was unclear; the Stop the reactions button beside it says the rest. The message's link is written out, since Discord shows it as its channel and a message icon, so "in #channel" went too.
- `tickets.panel.logs`: history ("as set up before the panel").
- `tickets.panel.testFull`: the parenthesis held the reason; now one sentence says what's wrong.
- `tickets.panel.testGone`: "is gone" for what happened, "was deleted".
- `tickets.panel.testOpenAlready`: "with its Close button" is the obvious way.
- `tickets.panel.testOpen`: "Close it with its Close button." is the obvious way (rule 4).
- `tickets.panel.notPosted`: "for when you try again" was filler.
- `tickets.panel.unposted`: a colon joined two sentences; "the message you wrote for the button" for "the button's message".
- `tickets.panel.postedToo`: telling the admin to delete the old message if they don't want it is the obvious; the link to it stays.

Left as they were: the docs pages (`tickets.docs`, which follow `plans/docs-style.md` and
get their own pass), the log lines, the transcripts' lines, the controls' short answers,
the forms' labels and the warnings about the category's permissions, which already say what
happened and what to do.
