## Where Roc hurts: a handler that needs the result of one REST call before the next.
## Today (ticket.ts) this is three awaits in a row:
##   const channel = await guild.channels.create(...)
##   await channel.send(header)
##   await db.addTicket(channel.id, creator)
##
## With effects-as-data the handler has to return a continuation: "do this request,
## then call me back with the answer". Roc can put closures in data, so it works,
## but every await becomes a nesting level (or a hand-written state machine).

Request : [
	CreateChannel({ guild_id : Str, name : Str, parent : Str }),
	SendMessage({ channel_id : Str, content : Str }),
]
Response : [Channel({ id : Str }), Sent({ id : Str }), Failed(Str)]

Step := [
	Done(Str),
	## run the request, then continue with its response
	Then(Request, Box((Response -> Step))),
	## a synchronous DB write; with SQLite (Phase 7) this can be a plain effect
	SaveTicket({ channel_id : Str, creator : Str }, Box((Step))),
]

create_ticket : { guild_id : Str, category : Str, creator : Str } -> Step
create_ticket = |{ guild_id, category, creator }| {
	Then(
		CreateChannel({ guild_id, name: "ticket-${creator}", parent: category }),
		Box.box(|created| match created {
			Channel({ id }) =>
				Then(
					SendMessage({ channel_id: id, content: "Ticket opened by <@${creator}>" }),
					Box.box(|_| SaveTicket({ channel_id: id, creator }, Box.box(Done("Ticket created: <#${id}>")))),
				)
			_ => Done("× Error: couldn't create the ticket channel")
		}),
	)
}

## A fake platform for tests: answers every request with a canned response.
run_fake : Step, List(Str) -> (Str, List(Str))
run_fake = |step, log| match step {
	Done(reply) => (reply, log)
	Then(CreateChannel(c), k) => run_fake(Box.unbox(k)(Channel({ id: "999" })), log.append("create ${c.name}"))
	Then(SendMessage(m), k) => run_fake(Box.unbox(k)(Sent({ id: "1" })), log.append("send ${m.channel_id}: ${m.content}"))
	SaveTicket(t, k) => run_fake(Box.unbox(k), log.append("save ${t.channel_id}"))
}

expect {
	(reply, log) = run_fake(create_ticket({ guild_id: "g", category: "cat", creator: "42" }), [])
	reply == "Ticket created: <#999>"
	and log == ["create ticket-42", "send 999: Ticket opened by <@42>", "save 999"]
}
