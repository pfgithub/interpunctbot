## A port of src/fancy/user/commands/remindme.ts, two ways.

Interaction : { guild_id : [InGuild(Str), InDm], channel_id : Str, user_id : Str, now_ms : U64 }

TimedEvent : [SendPm({ user_id : Str, message : Str })]

# ---- Style A: effects as data. The handler is pure and returns what should happen;
# the platform runs it (DB insert, then the interaction reply). Testable with `expect`.

Effect : [
	QueueEvent({ for_guild : Str, search : Str, in_ms : U64, event : TimedEvent }),
	Reply({ text : Str, visibility : [Public, Private] }),
]

quote_lines : Str -> Str
quote_lines = |text| text.split_on("\n").map(|l| "> ${l}") |> Str.join_with("\n")

remindme : Interaction, { when_ms : U64, message : Str } -> List(Effect)
remindme = |ix, { when_ms, message }| {
	match ix.guild_id {
		InDm => [Reply({ text: "× Error: Not supported in DMs", visibility: Private })]
		InGuild(guild_id) => {
			due_s = (ix.now_ms + when_ms) // 1000
			[
				QueueEvent({
					for_guild: guild_id,
					search: "REMINDME:${ix.user_id}",
					in_ms: when_ms,
					event: SendPm({
						user_id: ix.user_id,
						message: "Reminder in <#${ix.channel_id}> from <t:${(ix.now_ms // 1000).to_str()}>:\n${quote_lines(message)}",
					}),
				}),
				Reply({ text: "Reminder set for <t:${due_s.to_str()}> (<t:${due_s.to_str()}:R>)", visibility: Private }),
			]
		}
	}
}

expect {
	ix = { guild_id: InDm, channel_id: "1", user_id: "2", now_ms: 0 }
	remindme(ix, { when_ms: 1000, message: "hi" }) == [Reply({ text: "× Error: Not supported in DMs", visibility: Private })]
}

expect {
	ix = { guild_id: InGuild("g"), channel_id: "c", user_id: "u", now_ms: 1_000_000 }
	effects = remindme(ix, { when_ms: 3_600_000, message: "a\nb" })
	match effects {
		[QueueEvent(q), Reply(r)] =>
			q.search == "REMINDME:u"
			and q.event == SendPm({ user_id: "u", message: "Reminder in <#c> from <t:1000>:\n> a\n> b" })
			and r.text == "Reminder set for <t:4600> (<t:4600:R>)"
		_ => Bool.False
	}
}

# ---- Style B: effectful functions. Reads like the TypeScript, but needs a platform
# that provides `Timers.queue!` and `Clock.now_ms!`, and it can't be tested without one.
#
# remindme! : Interaction, { when_ms : U64, message : Str } => Try(Reply, _)
# remindme! = |ix, { when_ms, message }| {
#     guild_id = match ix.guild_id {
#         InGuild(id) => id
#         InDm => return Ok(Reply.error("Not supported in DMs"))
#     }
#     now = Clock.now_ms!()
#     Timers.queue!({ for_guild: guild_id, search: "REMINDME:${ix.user_id}", ... }, when_ms)?
#     Ok(Reply.private("Reminder set for <t:${((now + when_ms) // 1000).to_str()}>"))
# }
