Db := [].{
	## Per-guild settings blobs, stored as JSON text (as in the `guilds` table today).
	get_setting! : Str, Str => Try(Str, [NotFound])
	set_setting! : Str, Str, Str => {}
}
