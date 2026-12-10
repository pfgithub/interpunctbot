## A port of src/fancy/user/persistent/rock_paper_scissors.ts.
##
## libfancy stores the state and re-runs the render function on each click, with
## closures for onClick. In Roc the click handler is a tag (Elm style) instead of a
## closure: `Pick(Rock)` is plain data, so it can go straight into the button's
## custom_id and the platform can route the click back after a restart.

# ---- the part of a "fancy" platform API this needs (would live in the platform)

Mention : { user : Str, ping : Bool }
Text : [Plain(Str), Bold(Str), Italic(Str), At(Mention)]
Button(msg) : { label : Str, style : [Gray, Blue, Green, Red], on_click : msg }
Message(msg) : { text : List(Text), buttons : List(List(Button(msg))) }

## What a click handler can answer: change the persistent message, or tell only the clicker something.
Update(state) : [Update(state), Ephemeral(Str)]

# ---- the game

Choice : [Rock, Paper, Scissors]
Player : { id : Str, choice : [Chosen(Choice), NotReady] }
State : { p1 : Player, p2 : [Joined(Player), Waiting] }
Msg : [Pick(Choice)]

start : Str -> State
start = |starter| { p1: { id: starter, choice: NotReady }, p2: Waiting }

on_click : State, Str, Msg -> Update(State)
on_click = |state, clicker, Pick(choice)| {
	pick : Player -> Try(Player, Update(State))
	pick = |player|
		match player.choice {
			NotReady => Ok({ ..player, choice: Chosen(choice) })
			Chosen(_) => Err(Ephemeral("You cannot change your selection."))
		}

	result =
		if state.p1.id == clicker {
			pick(state.p1).map_ok(|p1| { ..state, p1 })
		} else {
			match state.p2 {
				Joined(p2) if p2.id == clicker => pick(p2).map_ok(|p| { ..state, p2: Joined(p) })
				Joined(_) => Err(Ephemeral("There are already two players in this game."))
				Waiting => Ok({ ..state, p2: Joined({ id: clicker, choice: Chosen(choice) }) })
			}
		}

	match result {
		Ok(new_state) => Update(new_state)
		Err(e) => e
	}
}

name : Choice -> Str
name = |c| match c {
	Rock => "rock"
	Paper => "paper"
	Scissors => "scissors"
}

beats : Choice -> (Choice, Str, Str)
beats = |c| match c {
	Rock => (Scissors, "smashes", " to bits. ")
	Scissors => (Paper, "cut up", " into shreds. ")
	Paper => (Rock, "covers", ". ")
}

render : State -> Message(Msg)
render = |state| {
	match (state.p1, state.p2) {
		({ id: id1, choice: Chosen(c1) }, Joined({ id: id2, choice: Chosen(c2) })) =>
			if c1 == c2 {
				plural = if name(c1).ends_with("s") name(c1) else "${name(c1)}s"
				{
					text: [Plain("Tie. "), At({ user: id1, ping: Bool.False }), Plain(" and "), At({ user: id2, ping: Bool.False }), Plain("'s ${plural} refuse to fight eachother. No one wins.")],
					buttons: [],
				}
			} else {
				(beaten, verb, flavour) = beats(c1)
				(winner, wc, loser, lc) = if beaten == c2 (id1, c1, id2, c2) else (id2, c2, id1, c1)
				(_, wverb, wflavour) = if beaten == c2 (beaten, verb, flavour) else beats(c2)
				{
					text: [
						At({ user: winner, ping: Bool.True }),
						Plain("'s ${name(wc)} ${wverb} "),
						At({ user: loser, ping: Bool.False }),
						Plain("'s ${name(lc)}${wflavour}"),
						At({ user: winner, ping: Bool.True }),
						Plain(" wins."),
					],
					buttons: [],
				}
			}

		_ => {
			info = |label, player| match player {
				Joined(p) => [Plain("Player ${label}: "), At({ user: p.id, ping: p.choice == NotReady }), Plain(", "), if p.choice == NotReady Italic("Not Ready") else Bold("Ready")]
				Waiting => [Plain("Player ${label}: "), Italic("Press a button below to join")]
			}
			btn = |c| { label: name(c), style: Gray, on_click: Pick(c) }
			{
				text: [Bold("Rock Paper Scissors"), Plain("\n")]
					.concat(info("p1", Joined(state.p1)))
					.concat([Plain("\n")])
					.concat(info("p2", state.p2)),
				buttons: [[btn(Rock), btn(Paper), btn(Scissors)]],
			}
		}
	}
}

# ---- tests

click : Update(State), Str, Msg -> Update(State)
click = |prev, who, msg| match prev {
	Update(s) => on_click(s, who, msg)
	Ephemeral(e) => Ephemeral(e)
}

expect {
	s = Update(start("A")) |> click("A", Pick(Rock)) |> click("A", Pick(Paper))
	s == Ephemeral("You cannot change your selection.")
}

expect {
	s = Update(start("A")) |> click("B", Pick(Rock)) |> click("C", Pick(Paper))
	s == Ephemeral("There are already two players in this game.")
}

expect {
	s = Update(start("A")) |> click("A", Pick(Paper)) |> click("B", Pick(Rock))
	match s {
		Update(done) => render(done).text.first() == Ok(At({ user: "A", ping: Bool.True }))
		Ephemeral(_) => Bool.False
	}
}
