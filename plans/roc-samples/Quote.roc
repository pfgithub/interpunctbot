## The pure half of src/commands/quote.ts handleList: argument parsing and picking a
## quote. The pastebin fetch stays an effect (Http.get! or a returned request).

Args : { single : Bool, quickread : Bool, line : [Line(U64), Random], search : List(Str) }

parse_args : Str -> Args
parse_args = |cmd| {
	words = cmd.split_on(" ").keep_if(|w| !w.is_empty())
	(single, rest) = match words {
		["single", .. as tail] => (Bool.True, tail)
		_ => (Bool.False, words)
	}
	quickread = rest.contains("quickread")
	rest2 = rest.drop_if(|w| w == "quickread")
	(line, terms) = match rest2.last() {
		Ok(last) =>
			match U64.from_str(last) {
				Ok(n) => (Line(n), rest2.drop_last(1))
				Err(_) => (Random, rest2)
			}
		Err(_) => (Random, rest2)
	}
	{ single, quickread, line, search: terms.map(|t| t.with_ascii_lowercased()) }
}

## Pick a quote. `random` is passed in, so this stays pure and testable.
pick : List(Str), Args, U64 -> Try({ text : Str, author : [Author(Str), NoAuthor], index : U64, total : U64 }, [NothingFound])
pick = |quotes, args, random| {
	found = quotes.keep_if(|q| args.search.all(|term| q.with_ascii_lowercased().contains(term)))
	total = found.len()
	if total == 0 {
		return Err(NothingFound)
	}
	index = match args.line {
		Line(n) => if n == 0 0 else if n > total total - 1 else n - 1
		Random => random % total
	}
	quote = found.get(index) ?? ""
	match quote.split_on(" - ") {
		[text, author, ..] => Ok({ text, author: Author(author), index, total })
		_ => Ok({ text: quote, author: NoAuthor, index, total })
	}
}

expect parse_args("single cat 3") == { single: Bool.True, quickread: Bool.False, line: Line(3), search: ["cat"] }
expect parse_args("Dog quickread") == { single: Bool.False, quickread: Bool.True, line: Random, search: ["dog"] }

expect {
	quotes = ["Hello there - Kenobi", "General Kenobi - Grievous", "no author here"]
	pick(quotes, parse_args("kenobi 2"), 0) == Ok({ text: "General Kenobi", author: Author("Grievous"), index: 1, total: 2 })
}

expect pick(["a", "b"], parse_args("zzz"), 0) == Err(NothingFound)
