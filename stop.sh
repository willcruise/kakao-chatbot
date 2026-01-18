#!/bin/bash

echo "======================================"
echo "설비 정비 요청 챗봇 시스템 중지"
echo "======================================"
echo ""

# Determine Docker Compose command
if command -v docker-compose &> /dev/null; then
    DOCKER_COMPOSE=("docker-compose")
elif docker compose version &> /dev/null; then
    DOCKER_COMPOSE=("docker" "compose")
else
    echo "❌ Docker Compose가 설치되어 있지 않아 컨테이너를 중지할 수 없습니다."
    exit 1
fi

# Cloudflare tunnel settings
CLOUDFLARE_TUNNEL_ID="7082d1c3-4b07-4081-b9d2-3a7954351356"
CLOUDFLARE_PID_FILE=".cloudflared.pid"

# Stop Cloudflare tunnel if running
echo "Cloudflare 터널 중지 중..."
if [ -f "$CLOUDFLARE_PID_FILE" ]; then
    CLOUDFLARE_PID=$(cat "$CLOUDFLARE_PID_FILE")
    if kill -0 "$CLOUDFLARE_PID" &> /dev/null; then
        kill "$CLOUDFLARE_PID"
        wait "$CLOUDFLARE_PID" 2>/dev/null
        echo "✓ Cloudflare 터널 프로세스를 종료했습니다."
    else
        echo "   저장된 PID($CLOUDFLARE_PID)이 실행 중이 아닙니다."
    fi
    rm -f "$CLOUDFLARE_PID_FILE"
else
    if pgrep -f "cloudflared tunnel run ${CLOUDFLARE_TUNNEL_ID}" > /dev/null; then
        pkill -f "cloudflared tunnel run ${CLOUDFLARE_TUNNEL_ID}"
        echo "✓ Cloudflare 터널 프로세스를 종료했습니다."
    else
        echo "   실행 중인 Cloudflare 터널이 없습니다."
    fi
fi
echo ""

# Stop Docker containers
echo "PostgreSQL 컨테이너 중지 중..."
"${DOCKER_COMPOSE[@]}" stop

echo ""
echo "✓ 시스템 중지 완료"
echo ""
echo "컨테이너를 완전히 삭제하려면: ${DOCKER_COMPOSE[*]} down"
echo "데이터까지 삭제하려면: ${DOCKER_COMPOSE[*]} down -v"
