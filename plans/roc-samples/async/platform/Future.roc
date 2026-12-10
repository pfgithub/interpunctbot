## A handle to work the host is running concurrently. `a` is what it produces.
Future(a) := { id : U64, result : [Never(a), Pending] }.{
	## Host primitives. A type variable may only appear inside a Box in a hosted function's type.
	spawn_raw! : Box(({} => Box(a))) => U64
	await_raw! : U64 => Box(a)

	start! : ({} => a) => Future(a)
	start! = |work| Future.{ id: spawn_raw!(Box.box(|{}| Box.box(work({})))), result: Pending }

	await! : Future(a) => a
	await! = |future| Box.unbox(await_raw!(future.id))
}
