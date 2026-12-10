import Future

Io := [].{
	## Start `work` concurrently; get its result later with `.await!()`.
	async! : ({} => a) => Future(a)
	async! = |work| Future.start!(work)
}
