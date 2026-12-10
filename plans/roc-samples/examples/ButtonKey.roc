## Clearly better: button routing for the button games (tictactoe.ts parseInteractionKey + the GAME handler).

Connect4Action : [Drop(U8)]
TicTacToeAction : [Place(U8), Resign]

## Every game in one closed union: adding a game makes every `match` that misses it a compile error.
Action : [Connect4(Connect4Action), TicTacToe(TicTacToeAction), Join]

ButtonKey : { game : U64, stage : U64, action : Action }

to_custom_id : ButtonKey -> Try(Str, [TooLong])
to_custom_id = |key| {
	id = Json.to_str(key)
	if id.count_utf8_bytes() > 100 Err(TooLong) else Ok(id)
}

from_custom_id : Str -> Try(ButtonKey, [InvalidJson(Str)])
from_custom_id = |id| Json.parse(id)

expect {
	key = { game: 42, stage: 3, action: TicTacToe(Place(4)) }
	match to_custom_id(key) {
		Ok(id) => from_custom_id(id) == Ok(key)
		Err(_) => Bool.False
	}
}

# a button from an old version of the bot, or a forged one, fails to parse instead of becoming `kind as GameKind`
expect from_custom_id("{\"game\":1,\"stage\":0,\"action\":{\"Chess\":{}}}").is_err()

main! = |_args| {
	echo!(to_custom_id({ game: 42, stage: 3, action: TicTacToe(Place(4)) }) ?? "too long")
	Ok({})
}
