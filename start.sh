#!/bin/bash

echo "======================================"
echo "설비 정비 요청 챗봇 시스템 시작"
echo "======================================"
echo ""

# Ensure log directory exists
mkdir -p logs

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    echo "❌ Docker가 설치되어 있지 않습니다."
    echo "   Docker를 먼저 설치해주세요: https://docs.docker.com/get-docker/"
    exit 1
fi

# Check if Docker Compose is installed (plugin or legacy binary)
if command -v docker-compose &> /dev/null; then
    DOCKER_COMPOSE=("docker-compose")
elif docker compose version &> /dev/null; then
    DOCKER_COMPOSE=("docker" "compose")
else
    echo "❌ Docker Compose가 설치되어 있지 않습니다."
    echo "   Docker Compose를 먼저 설치해주세요."
    exit 1
fi

# Cloudflare tunnel settings
CLOUDFLARE_TUNNEL_ID="7082d1c3-4b07-4081-b9d2-3a7954351356"
CLOUDFLARE_CONFIG="${HOME}/.cloudflared/config.yml"
CLOUDFLARE_PID_FILE=".cloudflared.pid"
CLOUDFLARE_LOG="logs/cloudflared.log"

# Check if cloudflared is available
if ! command -v cloudflared &> /dev/null; then
    echo "❌ Cloudflare Tunnel(cloudflared)이 설치되어 있지 않습니다."
    echo "   설치 가이드: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/install-and-setup/installation/"
    exit 1
fi

# Check that the Cloudflare config exists
if [ ! -f "$CLOUDFLARE_CONFIG" ]; then
    echo "❌ Cloudflare 설정 파일을 찾을 수 없습니다: $CLOUDFLARE_CONFIG"
    echo "   cloudflared tunnel login 실행 후 config.yml을 생성해주세요."
    exit 1
fi

# Start application stack
echo "1. Docker Compose 서비스 시작 중..."
"${DOCKER_COMPOSE[@]}" up -d

# Wait for database to be ready
echo "2. 데이터베이스 준비 대기 중..."
sleep 5

# Check if database is ready
until docker exec chatbot_postgres pg_isready -U chatbot_user -d chatbot_repair &> /dev/null; do
    echo "   데이터베이스 연결 대기 중..."
    sleep 2
done

echo "✓ 데이터베이스 준비 완료"
echo ""

# Verify app container status
echo "3. 애플리케이션 컨테이너 상태 확인 중..."
APP_CONTAINER="chatbot_app"
APP_STATUS="unknown"

for _ in {1..10}; do
    APP_STATUS=$(docker inspect -f '{{.State.Status}}' "$APP_CONTAINER" 2>/dev/null || echo "unknown")
    if [ "$APP_STATUS" = "running" ]; then
        break
    fi
    sleep 2
done

if [ "$APP_STATUS" = "running" ]; then
    echo "   ✓ 애플리케이션 컨테이너가 실행 중입니다."
else
    echo "   ⚠ 애플리케이션 컨테이너 상태: $APP_STATUS"
    echo "     로그 확인: ${DOCKER_COMPOSE[*]} logs app"
fi
echo ""

# Start Cloudflare Tunnel if not already running
echo "4. Cloudflare 터널 확인 중..."
if pgrep -f "cloudflared tunnel run ${CLOUDFLARE_TUNNEL_ID}" > /dev/null; then
    echo "   Cloudflare 터널이 이미 실행 중입니다."
else
    echo "   Cloudflare 터널을 시작합니다..."
    nohup cloudflared tunnel --config "$CLOUDFLARE_CONFIG" run "$CLOUDFLARE_TUNNEL_ID" > "$CLOUDFLARE_LOG" 2>&1 &
    CLOUD_PID=$!
    echo "$CLOUD_PID" > "$CLOUDFLARE_PID_FILE"
    echo "   ✓ Cloudflare 터널 시작 완료 (PID: $CLOUD_PID, 로그: $CLOUDFLARE_LOG)"
fi
echo ""

# Start server
echo "5. 서비스 상태 안내"
echo "   - 애플리케이션 로그: ${DOCKER_COMPOSE[*]} logs -f app"
echo "   - 데이터베이스 로그: ${DOCKER_COMPOSE[*]} logs -f postgres"
echo ""
echo "======================================"
echo "✓ 시스템 시작 완료!"
echo "======================================"
echo ""
echo "대시보드: http://localhost:3000"
echo "공개 주소: https://filecree.com"
echo ""
echo "중지하려면 ./stop.sh 를 실행하세요"
echo ""
