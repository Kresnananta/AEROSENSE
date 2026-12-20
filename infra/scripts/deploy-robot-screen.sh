#!/usr/bin/env bash
set -euo pipefail
umask 077
web="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
backend="$HOME/aerosense-api"
if [[ ! -f "$backend/.env" || ! -f "$backend/api/server.mjs" ]]; then
  echo 'Instalasi API ~/aerosense-api tidak ditemukan. Source belum diubah.' >&2
  exit 1
fi
backup="$backend/face-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
files=(api/server.mjs api/access.mjs api/web.mjs api/browser-voice.mjs api/core.mjs)
for file in api/robot-face-relay.mjs api/voice-templates.mjs api/nodes.mjs api/deployment-revision.json; do
  if [[ -f "$backend/$file" ]]; then files+=("$file"); fi
done
tar -czf "$backup" -C "$backend" "${files[@]}"
cp "$web/web/backend/src/server.mjs" "$web/web/backend/src/access.mjs" "$web/web/backend/src/web.mjs" "$web/web/backend/src/core.mjs" "$web/web/backend/src/robotFaceRelay.mjs" "$web/web/backend/src/browserVoice.mjs" "$web/web/backend/src/voiceTemplates.mjs" "$web/web/backend/src/nodes.mjs" "$backend/api/"
printf '{"commit":"%s"}\n' "$(git -C "$web" rev-parse HEAD)" > "$backend/api/deployment-revision.json"
cd "$backend"
if ! docker compose up -d --build aerosense-api || ! bash "$web/web/backend/scripts/wait-api.sh"; then
  tar -xzf "$backup" -C "$backend"
  docker compose up -d --build aerosense-api
  echo 'API gagal diperbarui; source sebelumnya dipulihkan.' >&2
  exit 1
fi
status="$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:8080/v1/robot-face/status)"
[[ "$status" == 401 ]] || { echo "Pemeriksaan akses API gagal: HTTP $status" >&2; exit 1; }
cd "$web"
docker compose -f infra/compose/compose.web.yaml up -d --build web
curl --fail --retry 5 --retry-connrefused --retry-delay 2 http://127.0.0.1:8082/api/health
status="$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:8082/api/v1/robot-face/status)"
[[ "$status" == 401 ]] || { echo "Pemeriksaan proxy wajah gagal: HTTP $status" >&2; exit 1; }
printf '\nLayar: https://aerosense.me/robot-screen\nBackup: %s\n' "$backup"
