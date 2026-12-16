# Hand-test checklist (real Discord, test application)

For checks against real Discord after changes the tests can't fully cover (runbook, "Checks after a deploy"). The scenario tests run the real bot against a fake Discord, so they
already cover command logic, replies, permissions as the bot computes them, and the database. What they
**can't** show is how real Discord reacts: what it accepts, what actually pings, real permission
enforcement, real latency, real uploads, the real third-party APIs, and behaviour after a restart with
cold caches. That's what this list is for. Roughly in priority order.

Setup: the test application invited to a test server (two if you can: one where you're owner, one where
you're a plain member), a second Discord account, `services.interpunct.edge.totalShards = 2` on the test
deploy (so each of the two bot processes has a shard, and `ip!stats` counts across them), and a copy of real data restored from a backup
(runbook, "Restoring") if you want existing configurations exercised.

## 1. Boot and registration

- [ ] All shards reach ready (`journalctl -u interpunct-edge -u interpunct`), heartbeat turns green.
- [ ] Slash commands register without errors (Discord validates names, descriptions and option limits;
      the fake doesn't). Check `/` in the test server lists them.
- [ ] `ip!stats` (both bot processes), `ip!help`, `/help`.

## 2. Pings (mentions are now off by default; intended pings opt in)

Have the second account watch for actual notifications, not just the text.

- [ ] A custom command whose text contains `@everyone` and a role mention: **no** ping.
- [ ] A pinbottom message (`/msgs pinbottom`) containing `@everyone`, set by someone **with** Mention
      Everyone: the reposted message **does** ping. Set by someone without it: mentions stripped, with
      the warning.
- [ ] Welcome message with `{Mention}`: the joining account **is** pinged. Goodbye message: no pings.
- [ ] Tickets: the header pings the ticket creator; the staff ping (set in `/ticket`) pings the role;
      self-assign (📝) pings as before.
- [ ] Ordinary command replies still mention the person who ran the command where they used to.
- [ ] Trivia / 2-player game joins ping the players.

## 3. After a restart (cold caches, cache limits, partials)

`systemctl restart interpunct`, then without posting anything new in those channels:

- [ ] React 📬 on a ticket invitation posted **before** the restart (invitations can be years old).
- [ ] Quickrank: react with a rank emoji on an old message.
- [ ] Click buttons on old messages: a tic-tac-toe game, a role button from `/panel`.

## 4. Permissions and role hierarchy (real Discord enforces them)

- [ ] Quickrank / `ip!rank` / a `/panel` role button: give a role below the bot's top role (works) and one above it
      (clean error, no crash).
- [ ] Ticket open: the channel is created in the category with the right overwrites (the creator and
      staff can see it, `@everyone` can't). Close → the channel is deleted; with a transcripts channel chosen in `/ticket`, messages and attachments were copied there.
- [ ] `ip!purge 50`, and Apps → interpunct → **Delete from here down** on a message with
      messages older than two weeks below it (the count goes up while it works); autodelete rules (prefix, user, role, channel) delete what they should.
- [ ] Autodelete with a role rule, then post through a **webhook** in that channel (a webhook message
      has no member).
- [ ] Autopublish in an announcement channel (crosspost).
- [ ] Remove Manage Messages from the bot, trigger an autodelete: no crash; one deduped error report.

## 5. Uploads, components, modals

- [ ] `/spoiler` with an image, a video and an unusual file type.
- [ ] Ticket transcripts with an attachment.
- [ ] `/panel` end to end (create, add a role button, post, click).

## 6. Third-party services (stubbed in tests)

- [ ] `ip!speedrun` commands (speedrun.com), `ip!trivia` (opentdb), a pastebin quote list
      (`/command` → **Add a quote list**, then use it), `ip!inspirobot`.
- [ ] `/send`: choose two channels, write a message, submit: it is posted in both.
- [ ] On one of the bot's messages, Apps → interpunct → **Edit**: the modal shows the message's
      text, submit edits it. **View source** on a long message replies with `source.md`.

## 7. Members intent features

- [ ] Welcome / goodbye with the second account joining/leaving.
- [ ] Autoban: set a word and a channel, join with an account whose name contains it → banned,
      and the channel says so; **Unban** there lets the account join again.
- [ ] `ip!members @role`.

## 8. Timing (server location)

- [ ] Button games feel responsive (connect4, checkers): note the click-to-update delay.
- [ ] A ticket open (several API calls in a row) finishes comfortably inside Discord's 3-second
      interaction deadline.

## 9. Owner/ops paths

- [ ] `ip!restart` (owner): the bot comes back and edits the "Restarting…" message (state dir path).
- [ ] Kick the test bot from a server: ten minutes later its rows are gone (`select count(*) from guilds where id = …`).
- [ ] `select * from error_reports` and `select * from usage_daily` after the session: no message
      content anywhere; usage counts look right.
- [ ] Memory after an hour of use (`systemctl status interpunct`), per bot process ≤ ~500 MB.
