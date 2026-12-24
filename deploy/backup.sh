#!/bin/sh
# Saves the database and the stored files to backup/<date>, and deletes backups older than 14 days.
# Deleted accounts live on in backups, so do not keep them longer than you need. Restoring: docs/07-hosting.md
set -eu
umask 077
cd "$(dirname "$0")/.."
to="backup/$(date +%Y-%m-%d_%H-%M)"
mkdir -p "$to"
docker compose exec -T db pg_dump -U bodyid -Fc bodyid > "$to/database.dump"
docker compose exec -T app tar -cz -C /data . > "$to/files.tar.gz"
find backup -mindepth 1 -maxdepth 1 -type d -mtime "+${KEEP_DAYS:-14}" -exec rm -r {} +
echo "Saved to $to"
