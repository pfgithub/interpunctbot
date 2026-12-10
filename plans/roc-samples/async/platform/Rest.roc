Rest := [].{
	create_channel! : { guild_id : Str, name : Str, parent : Str } => Try({ id : Str }, [RestErr(Str)])
	get_member! : Str, Str => Try({ nick : Str }, [RestErr(Str)])
	send! : Str, Str => Try({ id : Str }, [RestErr(Str)])
}
