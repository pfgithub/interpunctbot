## Connect 4 rules: a port of src/commands/fun/gamelib/connect4.ts (pure logic only).

Color := [Red, Yellow].{
	is_eq : _

	other : Color -> Color
	other = |c| match c {
		Red => Yellow
		Yellow => Red
	}
}

Status : [Playing, Winner(Str), Tie]

Game : {
	## board.get(y).get(x); rows top to bottom
	board : List(List([Empty, Piece(Color)])),
	turn : Color,
	red : Str,
	yellow : Str,
	status : Status,
}

width : I64
width = 7
height : I64
height = 6

new_game : Str, Str -> Game
new_game = |red, yellow| {
	board: List.repeat(List.repeat(Empty, width.to_u64_wrap()), height.to_u64_wrap()),
	turn: Red,
	red,
	yellow,
	status: Playing,
}

tile_at : Game, I64, I64 -> [Empty, Piece(Color), Outside]
tile_at = |game, x, y| {
	if x < 0 or y < 0 {
		return Outside
	}
	match game.board.get(y.to_u64_wrap()) {
		Ok(row) =>
			match row.get(x.to_u64_wrap()) {
				Ok(Piece(c)) => Piece(c)
				Ok(Empty) => Empty
				Err(_) => Outside
			}
		Err(_) => Outside
	}
}

## The lowest empty row in a column, if the column isn't full.
drop_row : Game, I64 -> Try(I64, [ColumnFull])
drop_row = |game, x| {
	var $y = height - 1
	while $y >= 0 {
		if tile_at(game, x, $y) == Empty {
			return Ok($y)
		}
		$y = $y - 1
	}
	Err(ColumnFull)
}

## How many same-colored pieces in a row through (x, y) along (dx, dy)?
run_length : Game, Color, I64, I64, I64, I64 -> I64
run_length = |game, color, x, y, dx, dy| {
	count_dir = |sx, sy| {
		var $n = 0
		var $cx = x + sx
		var $cy = y + sy
		while tile_at(game, $cx, $cy) == Piece(color) {
			$n = $n + 1
			$cx = $cx + sx
			$cy = $cy + sy
		}
		$n
	}
	1 + count_dir(dx, dy) + count_dir(-dx, -dy)
}

is_full : Game -> Bool
is_full = |game| game.board.all(|row| row.all(|t| t != Empty))

player_of : Game, Color -> Str
player_of = |game, color| match color {
	Red => game.red
	Yellow => game.yellow
}

## A move by `clicker` in column `x`. Errors are shown to the clicker only.
play : Game, Str, I64 -> Try(Game, [NotYourTurn, ColumnFull, GameOver])
play = |game, clicker, x| {
	if game.status != Playing {
		return Err(GameOver)
	}
	if clicker != player_of(game, game.turn) {
		return Err(NotYourTurn)
	}
	y = drop_row(game, x)?
	row = game.board.get(y.to_u64_wrap()) ?? []
	new_row = row.set(x.to_u64_wrap(), Piece(game.turn)) ?? row
	board = game.board.set(y.to_u64_wrap(), new_row) ?? game.board
	placed = { ..game, board }
	won = [(1, 0), (0, 1), (1, 1), (1, -1)].any(|(dx, dy)| run_length(placed, game.turn, x, y, dx, dy) >= 4)
	status =
		if won
			Winner(player_of(game, game.turn))
		else if is_full(placed)
			Tie
		else
			Playing
	Ok({ ..placed, turn: game.turn.other(), status })
}

render : Game -> Str
render = |game| {
	rows = game.board.map(|row| {
		row.map(|t| match t {
			Empty => "<:w:648296516406083595>"
			Piece(Red) => "<:r:648226318017626132>"
			Piece(Yellow) => "<:y:648226318118420500>"
		})
		|> Str.join_with("")
	})
	header = match game.status {
		Playing => "<@${player_of(game, game.turn)}>'s turn"
		Winner(id) => "<@${id}> won!"
		Tie => "It's a tie."
	}
	"${header}\n${Str.join_with(rows, "\n")}"
}

# ---- tests: `roc test Connect4.roc`

play_all : Game, List((Str, I64)) -> Try(Game, _)
play_all = |game, moves| {
	var $g = game
	for (who, x) in moves {
		$g = play($g, who, x)?
	}
	Ok($g)
}

expect {
	g = new_game("A", "B")
	play(g, "B", 0) == Err(NotYourTurn)
}

expect {
	# A stacks column 0 four times, B plays column 1
	g = play_all(new_game("A", "B"), [("A", 0), ("B", 1), ("A", 0), ("B", 1), ("A", 0), ("B", 1), ("A", 0)])
	match g {
		Ok(done) => done.status == Winner("A")
		Err(_) => Bool.False
	}
}

expect {
	# diagonal win for A
	moves = [("A", 0), ("B", 1), ("A", 1), ("B", 2), ("A", 2), ("B", 3), ("A", 2), ("B", 3), ("A", 3), ("B", 6), ("A", 3)]
	match play_all(new_game("A", "B"), moves) {
		Ok(done) => done.status == Winner("A")
		Err(_) => Bool.False
	}
}

expect {
	full = play_all(new_game("A", "B"), [("A", 0), ("B", 0), ("A", 0), ("B", 0), ("A", 0), ("B", 0)])
	match full {
		Ok(g) => play(g, "A", 0) == Err(ColumnFull)
		Err(_) => Bool.False
	}
}

main! = |_args| {
	g = play_all(new_game("111", "222"), [("111", 3), ("222", 3), ("111", 4)]) ?? new_game("x", "y")
	echo!(render(g))
	Ok({})
}
