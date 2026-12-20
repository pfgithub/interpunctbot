// Running the migrations (migrations/), for src/migrate.ts and the tests.
//
// The 52 migrations from 2018 to 2026-12-14 were squashed into one, the baseline: the schema
// they left. A database that ran them all has them recorded in knex_migrations, so before
// knex runs, those rows become one row for the baseline, which knex then counts as done
// (knex refuses to run with recorded migrations whose files are missing).
//
// The last of them (PRE_BASELINE) are kept as they were in migrations/pre-baseline/, where
// knex doesn't look: a database that ran every squashed migration up to them but not all of
// them (production ran up to 20261211100100_guild_deletions.js) runs the missing ones from
// there first, each recorded as knex would, and is then adopted like the others. A database
// missing an earlier one is refused.

import path from "node:path";
import type { Knex } from "knex";

export const BASELINE = "20261215000000_baseline.js";

/** The migrations in the baseline, as knex recorded them. */
export const SQUASHED: readonly string[] = [
	"20180409211222_initial.js",
	"20180425205447_pastebin.js",
	"20180502215612_disabled_commands.js",
	"20180502215653_bot_updates.js",
	"20180507160923_rankmojis.js",
	"20180509173614_rankmoji_channel.js",
	"20180516150010_name_screening.js",
	"20180516154044_logging.js",
	"20180520132607_permreplacements.js",
	"20180530175705_multiquote.js",
	"20180530184859_speedrun.js",
	"20180606170805_unknown_command_messages.js",
	"20180814140051_welcome_goodbye.js",
	"20180814141840_rankingchannels.js",
	"20180902200106_failedPrecheckMessages.js",
	"20180902201033_channel_spacing.js",
	"20181115132500_speedrunv2.js",
	"20190908182102_pmonfailure.js",
	"20190929232019_fun.js",
	"20191119103010_channelinfo.js",
	"20200102165834_timed_events.js",
	"20200103153153_autodelete.js",
	"20200302193830_quickrank.js",
	"20200305222032_events.js",
	"20200307142646_namescreening2.js",
	"20200317140332_managebotrole.js",
	"20200414115210_workingevents.js",
	"20200414235022_removetime.js",
	"20200505180211_channeloptions.js",
	"20200505183337_channeloptions2.js",
	"20200729002828_ticket.js",
	"20201228104056_per_message.js",
	"20210526132631_games.js",
	"20210529200319_panels.js",
	"20221015100839_timed_events_at2.js",
	"20221022171308_errors.js",
	"20221028175320_timed_events_diagnostics.js",
	"20221117131413_index-fields.js",
	"20221117140250_index-fields-2.js",
	"20261210120000_error_reports.js",
	"20261210130000_timed_events_pending_index.js",
	"20261210140000_usage_daily.js",
	"20261211100000_games_last_used.js",
	"20261211100100_guild_deletions.js",
	"20261211120000_elements.js",
	"20261211120000_stats_daily.js",
	"20261211150000_reminders_feature_events.js",
	"20261211160000_timed_events_for_guild_text.js",
	"20261211160100_games_to_elements.js",
	"20261211170000_panels_last_updated_double.js",
	"20261212060000_autodelete_merge_rules.js",
	"20261214000000_settings_cleanup.js",
];

/** The squashed migrations kept in migrations/pre-baseline/, in the order they run. */
export const PRE_BASELINE: readonly string[] = SQUASHED.slice(
	SQUASHED.indexOf("20261211120000_elements.js"),
);

type Migration = { up(knex: Knex): Promise<void> };

/**
 * A database that ran every squashed migration before PRE_BASELINE: runs the ones of
 * PRE_BASELINE it hasn't, in order, each in its own transaction with its row in
 * knex_migrations, in a new batch (as `knex migrate:latest` would have).
 */
async function runPreBaseline(
	knex: Knex,
	names: ReadonlySet<string>,
	directory: string,
): Promise<void> {
	const missing = PRE_BASELINE.filter((n) => !names.has(n));
	if (missing.length === 0) return;
	const { batch } = (await knex("knex_migrations")
		.max("batch as batch")
		.first()) as { batch: number };
	for (const name of missing) {
		// eslint-disable-next-line @typescript-eslint/no-require-imports -- the migrations are CommonJS files outside the build, loaded as knex loads them
		const migration = require(
			path.join(directory, "pre-baseline", name),
		) as Migration;
		await knex.transaction(async (trx) => {
			await migration.up(trx);
			await trx("knex_migrations").insert({
				name,
				batch: batch + 1,
				migration_time: new Date(),
			});
		});
	}
}

/**
 * A database that ran every squashed migration (after runPreBaseline, if it needed it):
 * record the baseline in their place, in one transaction. Does nothing to a new database or
 * one that has the baseline already.
 */
async function adoptBaseline(knex: Knex, directory: string): Promise<void> {
	if (!(await knex.schema.hasTable("knex_migrations"))) return;
	const recorded = await knex<{ name: string }>("knex_migrations").select(
		"name",
	);
	const names = new Set(recorded.map((r) => r.name));
	const ran = SQUASHED.filter((n) => names.has(n));
	if (ran.length === 0) return;
	const firstMissing = SQUASHED.find((n) => !names.has(n));
	if (firstMissing !== undefined) {
		if (!PRE_BASELINE.includes(firstMissing))
			throw new Error(
				`The database ran ${ran.length} of the ${SQUASHED.length} migrations squashed into ${BASELINE}. Run the migrations of a version of the bot from before the squash first (the first missing one is ${firstMissing}).`,
			);
		await runPreBaseline(knex, names, directory);
	}
	await knex.transaction(async (trx) => {
		const { batch } = (await trx("knex_migrations")
			.max("batch as batch")
			.first()) as { batch: number };
		await trx("knex_migrations").whereIn("name", SQUASHED).delete();
		await trx("knex_migrations").insert({
			name: BASELINE,
			batch,
			migration_time: new Date(),
		});
	});
}

/** Runs every migration not run yet; returns knex's [batch, names run]. */
export async function migrateLatest(
	knex: Knex,
	directory: string,
): Promise<[number, string[]]> {
	await adoptBaseline(knex, directory);
	return (await knex.migrate.latest({ directory })) as [number, string[]];
}
