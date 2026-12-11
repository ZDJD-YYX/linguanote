#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
npx wrangler d1 export linguanote-db-v2 --remote --no-schema \
  --table wordbook --table cards --table reviews --table notes \
  --table settings --table practice_attempts --table ai_usage --table login_attempts \
  --output="backups/linguanote-user-$(date +%F).sql"
find backups -name 'linguanote-user-*.sql' -mtime +14 -delete
echo "backup complete: backups/linguanote-user-$(date +%F).sql"
