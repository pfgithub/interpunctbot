# Intents application (Server Members & Message Content)

_Owner action, if the approvals are no longer active. Keep the answers true: check them against the code and the privacy page before submitting._

Screenshots/videos: record in a test server (list below) and upload them as unlisted links.

**Server Members Intent**

_Why do you need the Guild Members intent?_ (draft)

> Server admins configure interpunct to post welcome and goodbye messages when members join or leave (`guildMemberAdd`/`guildMemberRemove`), and to auto-ban accounts whose names match a pattern the admins set, at join time, to stop raid/spam bots. Admins also use a member count by role (`ip!members`) and rank/role-assignment features that resolve the members being given roles. We only act on member events in servers that enabled these features.

Screenshots/videos: setting a welcome message and a member joining; a goodbye message; setting an autoban rule and a matching account getting banned on join; `ip!members @role`.

_Are you storing any API Data off-platform?_ **Yes** (draft explanation)

> We store server configuration in our database: server, channel, role and user IDs that admins configure (e.g. which roles a rank grants, ticket owners and assignees, game players), and the welcome/goodbye text admins write. We don't store member lists, profiles or presence. Data for a server can be deleted on request, and is not shared with anyone.

**Message Content Intent**

_Why do you need the Message Content intent?_ (draft)

> 1. **Prefix commands and custom commands.** Many servers use interpunct's text commands (`ip!…` or a custom prefix) and server-defined custom commands; we are migrating to slash commands, but custom commands and many servers still rely on prefixes.
> 2. **Autodelete rules.** Admins set rules that delete messages after a delay based on content (e.g. messages starting with another bot's prefix, or link/text-only rules in media channels).
> 3. **Tickets.** On close, the ticket conversation is saved as a transcript to a staff channel in the same server, so the server keeps a record.
> 4. **Games.** Word games (e.g. `randomword`) read guesses typed in chat.
>    Content is processed in memory to run these features and isn't logged.

Screenshots/videos: a prefix command and a custom command; an autodelete rule deleting a matching message; a ticket opened, closed, and its transcript posted in the log channel; a randomword round.

_Can users opt out of having their message content tracked?_ **Yes** (draft)

> We don't track message content. It's read only to run features a server admin turned on (commands with the server's prefix, autodelete rules, tickets, games). Admins can turn each feature off; users can use slash commands instead of prefix commands; ticket transcripts only include the ticket channel.

_Are you storing message content off-platform?_ **Yes, limited** (draft)

> Only content a user explicitly gives the bot to store: the text of a reminder until it's delivered, and server configuration written by admins (custom command responses, welcome/goodbye messages, ticket welcome text). We don't log or store other messages. Ticket transcripts are posted to the server's own Discord channel, not stored by us.

_Will the message content data be used to train ML/AI models?_ **No.**

**Worth considering before applying:** the fewer reasons, the easier the review. If prefix commands could go entirely (decide from the usage data, `plans/usage-queries.md`), Message Content would only be needed for autodelete-by-content, tickets and word games; mentions (`@interpunct help`) and DMs get content without the intent.
