#!/bin/sh
set -eu

if [ "${1:-}" = "migrate" ]; then
  PRISMA_CLI="$(node -p "require.resolve('prisma/build/index.js')")"

  # A deploy that dies mid-migration (container stop, host restart, crash)
  # leaves the migration marked unfinished in _prisma_migrations, and every
  # later `migrate deploy` then refuses to run (P3009) until someone runs
  # `migrate resolve` by hand — which is exactly how a routine redeploy turns
  # into a dead stack. Each migration runs inside a single transaction, so a
  # failed row means its transaction was rolled back and the database is
  # consistent: marking the row rolled back and re-running the migration is
  # safe. A migration that genuinely cannot apply fails again on the retry
  # with its real SQL error printed here, bounded so the loop always ends.
  #
  # Set MIGRATE_RESOLVE_ATTEMPTS=0 to fall back to the old fail-fast behavior.
  list_unfinished() {
    node -e '
      const { PrismaClient, createPrismaAdapter } = require("/app/backend/dist-seed/src/prisma/client.js")
      const client = new PrismaClient({ adapter: createPrismaAdapter() })
      // `finished_at IS NULL` alone also matches rows a previous heal already
      // marked rolled back (rolled_back_at set) — those are historical
      // bookkeeping, not blockers. Only never-finished, never-rolled-back
      // rows are the failed migrations P3009 refuses to run past.
      client.$queryRawUnsafe(
        "SELECT \"migration_name\" FROM \"_prisma_migrations\" WHERE \"finished_at\" IS NULL AND \"rolled_back_at\" IS NULL ORDER BY \"started_at\"",
      )
        .then((rows) => {
          console.log(rows.map((row) => row.migration_name).join("\n"))
          return client.$disconnect()
        })
        .catch((error) => {
          console.error(`migrate: could not list unfinished migrations: ${error.message}`)
          process.exit(1)
        })
    '
  }

  max_attempts="${MIGRATE_RESOLVE_ATTEMPTS:-3}"
  attempt=1
  while :; do
    if node "$PRISMA_CLI" migrate deploy; then
      exit 0
    fi
    if [ "$max_attempts" -le 0 ] || [ "$attempt" -ge "$max_attempts" ]; then
      echo "migrate: giving up after $attempt attempt(s) — fix the error above, or set MIGRATE_RESOLVE_ATTEMPTS higher" >&2
      exit 1
    fi
    unfinished="$(list_unfinished || true)"
    if [ -z "$unfinished" ]; then
      echo "migrate: no unfinished migration row to heal — see the Prisma error above" >&2
      exit 1
    fi
    echo "migrate: attempt $attempt failed; unfinished migration(s) from an interrupted deploy: $unfinished"
    echo "migrate: marking them rolled back (their transactions were rolled back) and retrying"
    for name in $unfinished; do
      if ! node "$PRISMA_CLI" migrate resolve --rolled-back "$name"; then
        echo "migrate: could not resolve '$name' — it stays unfinished and the next attempt reports it" >&2
      fi
    done
    attempt=$((attempt + 1))
  done
fi

exec node dist/main.js
