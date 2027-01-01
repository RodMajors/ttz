#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export HOME=/root
cd /opt/ttz
if [[ $# != 1 || ! $1 =~ ^deploy[[:space:]]([a-f0-9]{40}-[0-9]+-[0-9]+)$ ]]; then
  echo 'Expected a TTZ release identifier' >&2
  exit 2
fi
export TTZ_VERSION="${BASH_REMATCH[1]}"
exec 9>/opt/ttz/deploy.lock
flock -n 9 || { echo 'Another deployment is active' >&2; exit 1; }
compose() {
  docker compose --project-name ttz --file /opt/ttz/compose.yaml "$@"
}
pull_image() {
  local service=$1 attempt output reason
  for attempt in 1 2 3 4; do
    echo "Pulling TTZ $service (attempt $attempt/4)"
    if output=$(compose pull --quiet "$service" 2>&1); then
      return 0
    fi
    case "${output,,}" in
      *unauthorized*|*denied*|*"401 unauthorized"*|*"403 forbidden"*)
        echo "GHCR denied access to TTZ $service. Check package permissions and login." >&2
        return 1 ;;
      *"no space left"*)
        echo "Insufficient disk space for TTZ $service." >&2
        return 1 ;;
      *"connection reset"*) reason="connection reset" ;;
      *timeout*|*"deadline exceeded"*) reason="timeout" ;;
      *"manifest unknown"*|*"not found"*) reason="image not found" ;;
      *) reason="registry or transport error" ;;
    esac
    echo "TTZ $service pull failed: $reason. Download details withheld." >&2
    if (( attempt < 4 )); then
      sleep "$((5 * attempt))"
    fi
  done
  return 1
}
previous=""
if [[ -f current ]]; then
  previous=$(cat current)
  [[ $previous =~ ^[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || exit 1
fi
for file in api.env worker.env migrate.env backup.cnf; do
  [[ -s /etc/ttz/$file ]] || { echo "Missing /etc/ttz/$file" >&2; exit 1; }
done
compose config --quiet
pull_image web
pull_image api
install -d -m 700 /var/backups/ttz
backup="/var/backups/ttz/$(date -u +%Y%m%dT%H%M%SZ)-$TTZ_VERSION.sql.gz"
mysqldump --defaults-extra-file=/etc/ttz/backup.cnf --single-transaction --quick \
  --no-tablespaces --set-gtid-purged=OFF --databases ttz | gzip > "$backup.partial"
gzip -t "$backup.partial"
mv "$backup.partial" "$backup"
compose run --rm --no-deps --pull never migrate
healthy() {
  compose up -d --wait --wait-timeout 120 --pull never web api worker &&
    curl -fsS --max-time 8 http://127.0.0.1:13001/api/health/ready >/dev/null &&
    curl -fsS --max-time 8 http://127.0.0.1:13000/ >/dev/null
}
if ! healthy; then
  echo "Release failed. Database backup: $backup" >&2
  if [[ -n $previous && $previous != "$TTZ_VERSION" ]]; then
    echo "Restoring application version $previous without reversing migrations" >&2
    TTZ_VERSION=$previous
    healthy || echo "Application rollback failed; check docker compose logs" >&2
  elif [[ -z $previous ]]; then
    compose stop web api worker
  fi
  exit 1
fi
printf '%s\n' "$TTZ_VERSION" > current.next
mv current.next current
echo "TTZ ready: $TTZ_VERSION"
