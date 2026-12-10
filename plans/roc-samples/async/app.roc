app [handle!] { pf: platform "./platform/main.roc" }

import pf.Io
import pf.Rest
import pf.Future

## Today's ticket.ts, written as plain sequential effects. The host runs each event
## on its own fiber/thread, so a slow REST call only blocks this handler.
create_ticket! : Str, Str => Try(Str, [RestErr(Str)])
create_ticket! = |guild_id, creator| {
	# start a lookup we don't need yet ...
	member_f = Io.async!(|{}| Rest.get_member!(guild_id, creator))

	# ... while these run one after another
	channel = Rest.create_channel!({ guild_id, name: "ticket-${creator}", parent: "123" })?
	member = member_f.await!()?
	_ = Rest.send!(channel.id, "Ticket opened by ${member.nick} (<@${creator}>)")?
	Ok("Ticket created: <#${channel.id}>")
}

## Fan out: N lookups at once.
nicks! : Str, List(Str) => List(Str)
nicks! = |guild_id, user_ids| {
	# no List.map! in 0.1.0: starting effects over a list is a loop
	var $futures = []
	for id in user_ids {
		$futures = $futures.append(Io.async!(|{}| Rest.get_member!(guild_id, id)))
	}
	var $out = []
	for f in $futures {
		$out = $out.append(
			match f.await!() {
				Ok(m) => m.nick
				Err(_) => "?"
			},
		)
	}
	$out
}

handle! : Str => Str
handle! = |event| match create_ticket!(event, "42") {
	Ok(msg) => msg
	Err(RestErr(e)) => "× Error: ${e}"
}
