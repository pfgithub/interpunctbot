Member : { user : { id : Str, username : Str }, nick : Try(Str, [Missing]) }

parse_member : Str -> Try(Member, [InvalidJson(Str)])
parse_member = |s| Json.parse(s)

# 1. unknown fields (Discord adds fields all the time)
expect parse_member("{\"user\":{\"id\":\"1\",\"username\":\"a\",\"avatar_decoration_data\":{\"asset\":\"x\",\"sku_id\":[1,2]}},\"nick\":\"n\",\"new_thing\":{\"deep\":[{\"x\":null}]}}").is_ok()

# 2. optional field missing
expect parse_member("{\"user\":{\"id\":\"1\",\"username\":\"a\"}}") == Ok({ user: { id: "1", username: "a" }, nick: Err(Missing) })

# 3. optional field present but null (Discord: "nick": null): the WHOLE parse fails.
#    Use Nullable(a) from Wrappers.roc for such fields.
expect parse_member("{\"user\":{\"id\":\"1\",\"username\":\"a\"},\"nick\":null}").is_err()

# 4. a field we need changes type
expect parse_member("{\"user\":{\"id\":1,\"username\":\"a\"}}").is_err()
