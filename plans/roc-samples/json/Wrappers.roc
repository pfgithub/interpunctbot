## `null` or a value.
Nullable(a) := [Null, Value(a)].{
	is_eq : _

	parser_for : fmt -> (st -> Try({ value : Nullable(a), rest : st }, err))
		where [
			a.parser_for : fmt -> (st -> Try({ value : a, rest : st }, err)),
			fmt.parse_null : fmt, st -> Try(st, err),
		]
	parser_for = |encoding| {
		Inner : a
		parse_inner = Inner.parser_for(encoding)
		|state| match encoding.parse_null(state) {
			Ok(rest) => Ok({ value: Null, rest })
			Err(_) => {
				parsed = parse_inner(state)?
				Ok({ value: Value(parsed.value), rest: parsed.rest })
			}
		}
	}
}

## Read the value if it has the expected shape; otherwise skip it and say so,
## instead of failing the whole payload. (Not generic: see the notes.)
LenientText := [Read(Nullable(Str)), Unreadable].{
	is_eq : _

	parser_for = |encoding| {
		parse_inner = Nullable.parser_for(encoding)
		|state| match parse_inner(state) {
			Ok(parsed) => Ok({ value: Read(parsed.value), rest: parsed.rest })
			Err(_) => {
				rest = Json.skip_json_value(encoding, state)?
				Ok({ value: Unreadable, rest })
			}
		}
	}
}

## Discord's channel types are numbers and new ones appear; keep unknown ones.
ChannelType := [Text, Voice, Category, Announcement, Forum, Other(U8)].{
	is_eq : _

	parser_for : fmt -> (st -> Try({ value : ChannelType, rest : st }, err))
		where [fmt.parse_u8 : fmt, st -> Try({ value : U8, rest : st }, err)]
	parser_for = |encoding| |state| {
		parsed = encoding.parse_u8(state)?
		value = match parsed.value {
			0 => Text
			2 => Voice
			4 => Category
			5 => Announcement
			15 => Forum
			n => Other(n)
		}
		Ok({ value, rest: parsed.rest })
	}
}

Channel : {
	id : Str,
	type : ChannelType,
	name : Try(Nullable(Str), [Missing]),
	topic : Try(LenientText, [Missing]),
}

parse_channel : Str -> Try(Channel, [InvalidJson(Str)])
parse_channel = |s| Json.parse(s)

expect {
	match parse_channel("{\"id\":\"1\",\"type\":0,\"name\":null}") {
		Ok(c) => c.name == Ok(Nullable.Null) and c.type == ChannelType.Text
		Err(_) => Bool.False
	}
}

expect {
	match parse_channel("{\"id\":\"1\",\"type\":99,\"name\":\"general\",\"topic\":{\"rich\":true}}") {
		Ok(c) => c.type == ChannelType.Other(99) and c.name == Ok(Nullable.Value("general")) and c.topic == Ok(LenientText.Unreadable)
		Err(_) => Bool.False
	}
}
