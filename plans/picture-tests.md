# Picture tests (testing bot only)

Commands for finding out what Discord does with pictures in components v2 messages, before
the fancy designs pick a way to store pictures. They live in `src/bot/features/pictest` and
are never on for users: they register only with `INTERPUNCT_PICTURE_TESTS=1`, and only the
bot's owners (`owners` in `config/config.json`) can run them. With the same variable the edge
also allows `POST /attachments/refresh-urls`, which nothing else uses.

## Running

    # config/config.json: your user id in "owners"; "syncSlashCommands": true syncs the slash commands
    npm run build && INTERPUNCT_PICTURE_TESTS=1 DISCORD_TOKEN=<testing bot token> scripts/dev.sh

Then in a server with the testing bot (`ip!` or the slash commands):

| Command                 | What it shows                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pictest link <url>`    | Posts the picture twice in a components v2 gallery: the link as given, and without `ex`/`is`/`hm`. Says whether the link is signed and until when (or expired), then what Discord stored for each after 4 seconds (loaded / not found, size, proxy). Works for any web address, so it also tests Discord fetching outside pictures. |
| `pictest refresh <url>` | Asks Discord for fresh links (refresh-urls) for the link as given and without its signature, and shows the new links and their expiry.                                                                                                                                                                                              |
| `pictest upload`        | A button that opens a form with a file upload. Shows what the form gave the bot (link, expiry, flags, ephemeral), tries refreshing that link, then posts it three ways: the form's link, the form's link without its signature, and the file sent in the message itself (downloaded into memory and uploaded again, nothing kept).  |
| `pictest flags <link>`  | A message's attachment flags and pictures now.                                                                                                                                                                                                                                                                                      |
| `pictest watch`         | For 15 minutes, every message sent in the channel with a file: its flags when it's sent and at every Message Update.                                                                                                                                                                                                                |

Every message the commands post (and every message given to `pictest flags`) is watched for 15
minutes: each Message Update on it is reported in the channel with its flags.

Flags shown: an attachment's spoiler (8), EXPLICIT (16), animated (32), GORE (64), SELF-HARM (128); a picture by link's `content_scan_metadata` (EXPLICIT, GORE, SELF-HARM, or fine). The content
scanning ones may depend on the server's explicit image filter setting.

To test an expired link: copy a picture's link from a message more than a day old, or run
`pictest link` on a form link the next day.

## Ticket transcripts today

`tickets/events.ts` copies each ticket message when it's created: it downloads every attachment
and uploads it again to the transcripts channel. It never reads the attachment flags, doesn't
watch Message Update (where the scanning flags may arrive), and keeps spoilers only by the
`SPOILER_` file name, not the spoiler flag. The copy is a new upload, so Discord scans it again
on its own; whether that copy gets flagged is something `pictest upload` (the third post) shows.
