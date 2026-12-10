app [handle!] { pf: platform "./platform/main.roc" }

import pf.Db

## About the same: ticket.ts `ticket autoclose`. Load settings, change one field, save, reply.

TicketSettings : { autoclose_ms : Try(U64, [Missing]), category : Try(Str, [Missing]) }

load_ticket! : Str => TicketSettings
load_ticket! = |guild_id| {
	empty = { autoclose_ms: Err(Missing), category: Err(Missing) }
	match Db.get_setting!(guild_id, "ticket") {
		Ok(json) => Json.parse(json) ?? empty
		Err(NotFound) => empty
	}
}

autoclose! : Str, U64 => Str
autoclose! = |guild_id, dur_ms| {
	ticket = load_ticket!(guild_id)
	updated = { ..ticket, autoclose_ms: if dur_ms == 0 Err(Missing) else Ok(dur_ms) }
	Db.set_setting!(guild_id, "ticket", Json.to_str(updated))

	if dur_ms == 0
		"Success! Ticket autoclose removed."
	else
		"Success! Tickets will be automatically closed if no one has said anything after the time period."
}

handle! : Str => Str
handle! = |guild_id| autoclose!(guild_id, 15 * 60 * 1000)
