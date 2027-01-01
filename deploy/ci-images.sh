#!/usr/bin/env bash
set -euo pipefail

if [[ ${GITHUB_ACTIONS:-} != true || ${DATABASE_URL:-} != mysql://ttz_ci:*@127.0.0.1:3306/ttz_test || ${REDIS_URL:-} != redis://127.0.0.1:6379/0 ]]; then
  echo "Run only with the disposable MySQL and Redis services in GitHub Actions." >&2
  exit 1
fi

docker build -f deploy/Dockerfile --target web -t ttz-web:ci .
docker build -f deploy/Dockerfile --target backend -t ttz-backend:ci .
docker run --rm --network host -e DATABASE_URL ttz-backend:ci \
  node packages/database/node_modules/prisma/build/index.js migrate status --schema packages/database/prisma/schema.prisma

cleanup() {
  docker rm -f ttz-ci-api ttz-ci-web ttz-ci-worker >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker run -d --name ttz-ci-api --network host -e DATABASE_URL -e REDIS_URL -e REDIS_ENABLED=true \
  -e API_HOST=127.0.0.1 -e PORT=13001 ttz-backend:ci
docker run -d --name ttz-ci-web --network host -e HOSTNAME=127.0.0.1 -e PORT=13000 ttz-web:ci
docker run -d --name ttz-ci-worker --network host -e DATABASE_URL -e REDIS_URL -e REDIS_ENABLED=true \
  -e TTZ_WCL_ACTIVITY_ID=1 -e BULL_BOARD_ENABLED=false \
  ttz-backend:ci node apps/worker/dist/worker.cjs
worker_ready() {
  timeout 6 docker exec -w /app/apps/worker ttz-ci-worker node -e '
    const { Queue } = require("bullmq");
    const queue = new Queue("ttz-activity-maintenance", { connection: { host: "127.0.0.1", port: 6379 } });
    queue.getCompleted(0, 5).then(jobs => {
      process.exitCode = jobs.some(job => job.name === "targeted-wcl-activity-attendance-poll" && job.returnvalue === 0) ? 0 : 1;
    }).finally(() => queue.close());
  '
}
for attempt in {1..30}; do
  if curl -fsS --max-time 4 http://127.0.0.1:13001/api/health/ready >/dev/null &&
    curl -fsS --max-time 6 http://127.0.0.1:13000/ >/dev/null &&
    curl -fsS --max-time 6 http://127.0.0.1:13000/sitemap.xml | grep -q 'https://ttzwow.com/' &&
    worker_ready; then
    exit 0
  fi
  sleep 2
done
docker logs --tail 40 ttz-ci-api
docker logs --tail 40 ttz-ci-web
docker logs --tail 40 ttz-ci-worker
exit 1
