platform ""
	requires {
		handle! : Str => Str
	}
	exposes [Io, Rest, Future, Db]
	packages {}
	provides { "roc_handle": handle_for_host! }
	hosted {
		"roc_future_spawn": Future.spawn_raw!,
		"roc_future_await": Future.await_raw!,
		"roc_rest_create_channel": Rest.create_channel!,
		"roc_rest_get_member": Rest.get_member!,
		"roc_rest_send": Rest.send!,
		"roc_db_get_setting": Db.get_setting!,
		"roc_db_set_setting": Db.set_setting!,
	}
	targets: {
		inputs_dir: "targets/",
		x64musl: { inputs: ["libhost.a", app], output: Exe },
	}

import Io
import Rest
import Future
import Db

handle_for_host! : Str => Str
handle_for_host! = |event| handle!(event)
