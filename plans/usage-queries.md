# Feature-usage data: what is collected and how to read it

The bot counts feature usage so that two decisions can be made from data after ~4–8 weeks
on the new server:

1. do text/prefix commands stay long term, or slash only?
2. which Message Content intent reasons do we keep?

Code: `src/observability/command-usage.ts`. Table: `usage_daily` (created by the baseline migration, `migrations/20261215000000_baseline.js`).
Tests: `tests/scenarios/usage.test.ts`, `tests/scenarios/usage-shutdown.test.ts`.

## What is stored

Counters only. One row per (UTC day, bot process, metric, key):

| column          |                                                                                  |
| --------------- | -------------------------------------------------------------------------------- |
| `day`           | `YYYY-MM-DD`, UTC                                                                |
| `process`       | the index of the bot process that wrote the row; each writes only its own rows   |
| `metric`, `key` | see below; keys are built only from names in the code                            |
| `count`         | number of events that day                                                        |
| `guilds`        | number of distinct guilds with at least one such event that day, in that process |

Never stored: message content, user/guild/channel ids, option values, custom command or
quote list names (counted as `custom_command`), button custom_id data. Guild ids are kept
in memory only (a `Set` per day and key, plus the 30-day sets below) and only their count
is written.

Writes: everything is aggregated in memory and written every 5 minutes, plus on
SIGTERM/SIGINT (systemd stops the service with SIGTERM to every process; each process writes
its counters before exiting, within 10 s). No database write per command. A crash (SIGKILL,
OOM) loses at most the last 5 minutes.

Retention: rows older than 400 days are deleted (by process 0, once a day). ~10 processes ×
a few hundred keys a day is on the order of 1–2 M rows a year; fine for Postgres. Change
`USAGE_KEPT_DAYS` in `src/jobs/retention.ts` to keep more.

### Metrics

| metric            | key                                                          | what                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `kind`            | invocation kind                                              | every command invocation, by how it was invoked                                                                                                                                      |
| `command`         | `kind\|command`                                              | per command and kind; `guilds` = distinct guilds using that command that way                                                                                                         |
| `result`          | `kind\|command\|result`                                      | how it ended (counted when the command finishes)                                                                                                                                     |
| `custom_command`  | `list` / `command` / `sendpanel`                             | custom command and quote-list invocations, by type                                                                                                                                   |
| `unknown_command` | `replied` / `not_replied`                                    | prefix commands that matched nothing; replied = the "command not found" message was sent (not_replied: the guild turned the message off, or it started with a non-letter like `$10`) |
| `autodelete`      | what the rule deletes: `all`, `chat`, `prefix`; or `publish` | autodelete rule matches (after the include/exclude roles), i.e. the rule acted on the message                                                                                        |
| `message_content` | feature                                                      | uses of features that only work with the Message Content intent (below)                                                                                                              |
| `active`          | `any`                                                        | a guild that used any command; `guilds` = distinct active guilds                                                                                                                     |
| `ticket`          | `opened` / `closed`                                          | tickets opened and closed                                                                                                                                                            |
| `member_message`  | `welcome` / `goodbye` / `welcome_missed` / `goodbye_missed`  | welcome and goodbye messages sent for a member joining or leaving, and those that couldn't be (the channel is gone or inter·punct can't post there)                                  |
| `element_stale`   | `redrawn` / `refused` / `retired`                            | presses on a stored element (a game, a panel) that couldn't act: the message was redrawn to its current state, or couldn't be, or its kind was replaced (the old panel editor)       |
| `error_hidden`    | `never` / `admins`                                           | text command errors the server's error setting hid                                                                                                                                   |
| `<metric>_30d`    | as `<metric>`                                                | rolling 30-day distinct guilds (below), for `kind`, `active`, `message_content`, `custom_command`, `autodelete`, `error_hidden`, `ticket` and `member_message`                       |

Invocation kinds:

| kind             |                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prefix_default` | `ip!cmd` in a guild using the default prefix                                                                                                                 |
| `prefix_custom`  | a prefix the guild set (e.g. `$cmd`)                                                                                                                         |
| `mention`        | `@inter·punct cmd`. Works **without** Message Content: Discord sends the content of messages that mention the bot                                            |
| `dm`             | a text command in a DM (DMs always come with content)                                                                                                        |
| `slash`          | slash commands; the command is `/name sub group…` (e.g. `/slowmode set`)                                                                                     |
| `context_menu`   | user/message context menu commands                                                                                                                           |
| `component`      | buttons and select menus (command = the handler name, e.g. `GAME`, `NONE`, `CREATETICKET`; `unknown` for one the code doesn't know), modal submits (`modal`) |

Text command names are the command's own name (aliases are merged: `rw` counts as
`randomword`). Prefix text that matched no built-in command is counted as one of
`custom_command`, `docs_page` (`ip!fun` shows the help page) or `unknown`.

Results: `ok`; `error` (the command threw: the user saw an internal error); `denied`
(missing permissions checked by the command router, theirs or the bot's, or fun commands
turned off in that guild); `usage` (arguments didn't parse; the user got usage help).
Commands that check permissions themselves, or reply with an error message, count as `ok`.

`message_content` keys:

| key                      | when                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `text_command`           | a prefix command in a guild (`prefix_default`, `prefix_custom`; not mentions or DMs) |
| `autodelete_prefix`      | an autodelete rule for messages starting with some text matched                      |
| `autodelete_textonly`    | a chat-only autodelete rule matched (it checks the text for links)                   |
| `autodelete_donotdelete` | `{{DoNotDelete}}` in a message stopped an autodelete                                 |
| `ticket_transcript`      | a ticket message was copied to the transcripts channel                               |
| `word_game`              | a `randomword` round started (guesses are read from message text)                    |
| `word_game_guess`        | a correct `randomword` guess                                                         |

Also content-dependent, but visible through their command counts: `editmsg` and
`viewmsgsource` (read another message's text).

## Limitations

- **Distinct guilds over a period aren't additive.** `guilds` is per day; summing days
  counts a guild once per day it was active ("guild-days"). The max of daily values is a
  lower bound on the period's distinct guilds, the sum an upper bound.
- For the main questions there is a **rolling 30-day distinct count** for the metrics
  listed above (`ROLLING_METRICS` in `src/observability/command-usage.ts`): rows `<metric>_30d` where `guilds`
  = distinct guilds over the 30 days ending on `day` (per process; sum over processes), and
  `count` = how many of those 30 days the writing process saw. The sets live in memory, so
  a restart starts the window again: **only rows with `count = 30` in every process cover a
  full 30 days**; others are lower bounds. If the bot is redeployed often, use the
  max-of-daily / sum-of-daily bounds instead.
- After a restart in the middle of a day, that day's `guilds` is a lower bound (the higher
  of the two processes' counts) since the ids from before the restart are gone. `count`
  is exact.
- If the number of shards or processes changes during a day, a guild can be in two processes
  that day and be counted twice.
- Slash and text commands have different names (`/ping` vs `ping`, `/slowmode set` vs
  `slowmode set`), so comparing them means matching names by hand.

## Queries (Postgres)

Last 30 days: `day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')`.

Daily invocations and distinct guilds by kind:

```sql
select day, key as kind, sum(count) as invocations, sum(guilds) as guilds
from usage_daily
where metric = 'kind' and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')
group by day, key
order by day, kind;
```

30-day distinct guilds by kind (only trust `full_window`):

```sql
select day, key as kind, sum(guilds) as guilds_30d, min(count) = 30 as full_window
from usage_daily
where metric = 'kind_30d'
group by day, key
order by day desc, kind;
```

The same for Message Content features: `metric = 'message_content'` (daily) and
`metric = 'message_content_30d'`.

Per command and kind over the last 30 days, with guild bounds:

```sql
with daily as (
  select day, key, sum(count) as c, sum(guilds) as g
  from usage_daily
  where metric = 'command' and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')
  group by day, key
)
select split_part(key, '|', 2) as command, split_part(key, '|', 1) as kind,
       sum(c) as invocations,
       max(g) as peak_daily_guilds,   -- lower bound on distinct guilds in the period
       sum(g) as guild_days           -- upper bound
from daily
group by key
order by invocations desc;
```

Text vs slash per command name (text names; slash ones start with `/`):

```sql
select split_part(key, '|', 2) as command,
  sum(count) filter (where key like 'prefix_default|%') as prefix_default,
  sum(count) filter (where key like 'prefix_custom|%')  as prefix_custom,
  sum(count) filter (where key like 'mention|%')        as mention,
  sum(count) filter (where key like 'dm|%')             as dm,
  sum(count) filter (where key like 'slash|%' or key like 'context_menu|%' or key like 'component|%') as interactions
from usage_daily
where metric = 'command' and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')
group by 1
order by sum(count) desc;
```

Results (error and denied rates) by command:

```sql
select split_part(key, '|', 1) as kind, split_part(key, '|', 2) as command,
  sum(count) filter (where split_part(key, '|', 3) = 'ok')     as ok,
  sum(count) filter (where split_part(key, '|', 3) = 'error')  as error,
  sum(count) filter (where split_part(key, '|', 3) = 'denied') as denied,
  sum(count) filter (where split_part(key, '|', 3) = 'usage')  as usage
from usage_daily
where metric = 'result' and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')
group by 1, 2
order by error desc nulls last;
```

Autodelete by rule type, custom commands, unknown commands:

```sql
select metric, key, sum(c) as events, max(g) as peak_daily_guilds, sum(g) as guild_days
from (
  select day, metric, key, sum(count) as c, sum(guilds) as g
  from usage_daily
  where metric in ('autodelete', 'custom_command', 'unknown_command')
    and day >= to_char(now() - interval '30 days', 'YYYY-MM-DD')
  group by day, metric, key
) d
group by metric, key
order by metric, events desc;
```

On SQLite (development) use `substr`/`instr` instead of `split_part`, and
`date('now', '-30 days')` instead of `to_char(...)`.
