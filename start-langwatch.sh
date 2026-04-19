#!/bin/bash
# Start LangWatch for XAgent tracing
# Usage: bash start-langwatch.sh

set -e
cd "$(dirname "$0")"

echo "==> Starting postgres + redis..."
docker compose -f compose.dev.yml up -d postgres redis

echo "==> Starting ClickHouse..."
docker rm -f clickhouse-langwatch 2>/dev/null || true
docker run -d \
  --name clickhouse-langwatch \
  --network langwatch_default \
  -p 8123:8123 \
  clickhouse/clickhouse-server

echo "==> Waiting for ClickHouse..."
until docker exec clickhouse-langwatch clickhouse-client --query "SELECT 1" >/dev/null 2>&1; do sleep 2; done

echo "==> Applying ClickHouse network fix..."
MSYS_NO_PATHCONV=1 docker exec clickhouse-langwatch bash -c 'cat > /etc/clickhouse-server/users.d/default-user.xml << '"'"'EOF'"'"'
<clickhouse>
  <users>
    <default>
      <networks>
        <ip>::/0</ip>
      </networks>
    </default>
  </users>
</clickhouse>
EOF'
MSYS_NO_PATHCONV=1 docker exec clickhouse-langwatch clickhouse-client --query "SYSTEM RELOAD CONFIG"

echo "==> Running ClickHouse migrations..."
docker run --rm \
  --network langwatch_default \
  --env-file langwatch/.env \
  -e "DATABASE_URL=postgresql://prisma:prisma@postgres:5432/mydb?schema=mydb" \
  -e REDIS_URL=redis://redis:6379 \
  -e CLICKHOUSE_URL=http://clickhouse-langwatch:8123/langwatch \
  -e SKIP_ENV_VALIDATION=true \
  langwatch/langwatch:latest \
  //bin/bash -c "cd langwatch && pnpm run task clickhouseMigrate" 2>&1 | grep -E "INFO|ERROR|warn" || true

echo "==> Stopping old langwatch containers..."
docker stop langwatch-min langwatch-workers 2>/dev/null || true
docker rm langwatch-min langwatch-workers 2>/dev/null || true

echo "==> Starting LangWatch web server..."
docker run -d \
  --name langwatch-min \
  --network langwatch_default \
  -p 5560:5560 \
  --env-file langwatch/.env \
  -e SKIP_ENV_VALIDATION=true \
  -e DISABLE_PII_REDACTION=true \
  -e INSTALL_METHOD=docker \
  -e START_WORKERS=false \
  -e NODE_ENV=production \
  -e "DATABASE_URL=postgresql://prisma:prisma@postgres:5432/mydb?schema=mydb" \
  -e REDIS_URL=redis://redis:6379 \
  -e CLICKHOUSE_URL=http://clickhouse-langwatch:8123/langwatch \
  -e ELASTICSEARCH_NODE_URL=disabled \
  -e SKIP_CLICKHOUSE_MIGRATE=true \
  -e SKIP_ELASTIC_MIGRATE=true \
  langwatch/langwatch:latest \
  //bin/bash -c "cd langwatch && pnpm start"

echo "==> Starting LangWatch workers..."
docker run -d \
  --name langwatch-workers \
  --network langwatch_default \
  --env-file langwatch/.env \
  -e SKIP_ENV_VALIDATION=true \
  -e DISABLE_PII_REDACTION=true \
  -e INSTALL_METHOD=docker \
  -e NODE_ENV=production \
  -e "DATABASE_URL=postgresql://prisma:prisma@postgres:5432/mydb?schema=mydb" \
  -e REDIS_URL=redis://redis:6379 \
  -e CLICKHOUSE_URL=http://clickhouse-langwatch:8123/langwatch \
  -e SKIP_CLICKHOUSE_MIGRATE=true \
  -e SKIP_ELASTIC_MIGRATE=true \
  langwatch/langwatch:latest \
  //bin/bash -c "cd langwatch && pnpm run start:workers"

echo ""
echo "Done! LangWatch starting at http://localhost:5560 (~60s for Next.js to compile)"
docker ps --format "  {{.Names}}: {{.Status}}" | grep -E "langwatch|clickhouse"
