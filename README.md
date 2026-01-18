## Kakao Chatbot Skill Server - Facility Repair System

This service provides a complete **facility repair request system** for Kakao iOpenBuilder chatbots. The skill server returns responses and parameters via **Output Context**, while block transitions and UI elements are configured in the admin center.

### Flow Overview

```
라인 선택 (Line) → 설비 입력 (Facility) → 증상 입력 (Symptom)
→ 사진 첨부 (Photo) → 긴급도 선택 (Urgency) → 최종 확인 (Request) → 접수 완료 (Submit)
```

### Endpoints

| Endpoint | Block | Description |
|----------|-------|-------------|
| `POST /kakao/line` | 라인 선택 | Select production line (A/B/C) |
| `POST /kakao/facility` | 설비 입력 | Enter equipment/facility name |
| `POST /kakao/symptom` | 증상 입력 | Describe the problem |
| `POST /kakao/photo` | 사진 첨부 | Upload photo (optional) |
| `POST /kakao/urgency` | 긴급도 선택 | Select urgency level |
| `POST /kakao/request` | 최종 확인 | Final confirmation (shows summary with "요청 접수" button) |
| `POST /kakao/submit` | 접수 완료 | Final submission confirmation with receipt number |

### Kakao Chatbot Admin Setup

#### 1. Create Skills

In **챗봇 관리자센터 → 스킬**, create 7 skills with these URLs:
- `{BASE_URL}/kakao/line`
- `{BASE_URL}/kakao/facility`
- `{BASE_URL}/kakao/symptom`
- `{BASE_URL}/kakao/photo`
- `{BASE_URL}/kakao/urgency`
- `{BASE_URL}/kakao/request`
- `{BASE_URL}/kakao/submit`

#### 2. Create Blocks and Configure Responses

For each block:
1. Create a new block in the scenario builder
2. Attach the corresponding skill to the block
3. **Configure block responses** in the block settings:
   - Add bot response text and buttons as needed
   - The skill will return simple text confirmations
   - Use **"봇 응답"** (Bot Response) settings to add buttons like "다음", "이전" etc.
4. **DO NOT enable "스킬데이터 사용"** - use standard block responses instead

#### 3. Connect Blocks in Scenario Builder

**IMPORTANT**: Use the scenario builder to connect blocks:

1. In the scenario builder, create connections (arrows) between blocks:
   ```
   라인 선택 → 설비 입력 → 증상 입력 → 사진 첨부 → 긴급도 선택 → 최종 확인 → 접수 완료
   ```

2. For each block, add a "다음" (Next) button in the bot response:
   - Action: "블록 전환" (Block transition)
   - Target: Next block in the flow

3. Optionally add "이전" (Previous) buttons to go back

4. The skill server will return text confirmations and parameters via Output Context

**Note**: You no longer need to configure Block IDs in environment variables, as navigation is handled by the scenario builder

#### 4. Configure Output Context (Required)

To pass data between blocks using **Output Context**:

1. In **each block**, create an Output Context named "request":
   - Go to block settings → Output Context
   - Add context name: `request`
   - Set lifespan: `10`

2. Set environment variables in your `.env` file:
```bash
KAKAO_REPAIR_CONTEXT_NAME=request
KAKAO_REPAIR_CONTEXT_LIFESPAN=10
```

3. The skill server will automatically store all collected data (line, facility, symptom, imageUrl, urgency) in this context
4. Each block can read previous data from the context to build the final repair request

### How It Works

The skill server uses a **parameter-based approach** instead of skill data:

1. **Skill returns**: Simple text confirmations + parameters via Output Context
2. **Admin center controls**: All UI elements (buttons, cards, block transitions)
3. **Data flow**: Each block reads previous data from context and adds new data
4. **Navigation**: Scenario builder connections + block response buttons

**Example flow for "Line Selection"**:
- User clicks button or types "A"
- Skill returns: `✓ A라인이(가) 선택되었습니다.`
- Skill stores in context: `{ line: "A", lineLabel: "A라인" }`
- Admin center button "다음" transitions to next block
- Next block reads `line` from context

### Documentation

- Kakao Skill Guide: `https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/make_skill`
- JSON Formats: `https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/answer_json_format`
- Output Context: `https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/use_context_output`

### Docker Deployment

The repository ships with a Docker Compose stack that runs the Node.js skill server and PostgreSQL together.

```bash
# Build containers and start in the background
docker compose up -d

# Check status
docker compose ps

# Follow logs
docker compose logs -f app
docker compose logs -f postgres

# Stop services
docker compose stop

# Remove containers (data persisted in volume)
docker compose down

# Remove containers and persistent volume
docker compose down -v
```

The database schema is automatically initialized on first startup. Application logs are written to `logs/` on the host.

**Database credentials (internal network):**
- Database: `chatbot_repair`
- User: `chatbot_user`
- Password: `chatbot_pass123`
- Host (inside Docker network): `postgres`
- Port: `5432`

**Access PostgreSQL directly:**
```bash
# Using docker exec
docker exec -it chatbot_postgres psql -U chatbot_user -d chatbot_repair

# Or with local psql client
psql -h localhost -U chatbot_user -d chatbot_repair
# Password: chatbot_pass123
```

### Systemd Services (Optional)

For persistent operation, copy the unit files from `systemd/` into `/etc/systemd/system/` and enable them:

```bash
sudo cp systemd/chatbotskill.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chatbotskill.service

sudo cp systemd/cloudflared-filecree.service /etc/systemd/system/
sudo systemctl enable --now cloudflared-filecree.service
```

The `chatbotskill.service` unit keeps the Docker stack running, while `cloudflared-filecree.service` maintains the Cloudflare tunnel for `filecree.com`. Logs can be inspected with `journalctl -u <service>`.

### Run locally (without Docker)

```bash
# Install dependencies
npm install

# Start PostgreSQL (Docker or local)
docker compose up -d postgres

# Start server
npm run start
```

**Access admin dashboard:**
Open browser and go to `http://localhost:3000`

**Health check:**

```bash
curl http://localhost:3000/health
```

**Test request (example payload):**

```bash
curl http://localhost:3000/kakao/symptom \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{
    "intent": {"id":"intent-id","name":"증상입력"},
    "userRequest": {"utterance":"에어컨이 작동하지 않아요"},
    "action": {"name":"증상입력블록","params":{}},
    "bot": {"id":"bot-id","name":"facility-repair-bot"}
  }'
```

### Admin Dashboard

The system includes a web-based admin dashboard for managing repair requests:

**Features:**
- Real-time statistics (total, new, waiting, in-progress, completed, delayed)
- Request list with filtering by status
- Detailed request view with history timeline
- Update request status with comments
- Auto-refresh every 30 seconds

**API Endpoints:**

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/requests` | List all requests (supports filtering) |
| GET | `/api/requests/:id` | Get request details |
| PATCH | `/api/requests/:id/status` | Update request status |
| GET | `/api/requests/:id/history` | Get status change history |
| GET | `/api/stats` | Get dashboard statistics |

**Query parameters for `/api/requests`:**
- `status` - Filter by status (신규/대기/작업중/완료/지연)
- `lineCode` - Filter by line (A/B/C)
- `startDate` - Filter by start date (ISO string)
- `endDate` - Filter by end date (ISO string)
- `limit` - Limit number of results

### Project Structure

```
chatbotskill/
├── src/
│   ├── index.js          # Main server + API endpoints
│   ├── db.js             # Database module
│   ├── line.js           # Line selection logic
│   ├── facility.js       # Facility input logic
│   ├── symptom.js        # Symptom input logic
│   ├── photo.js          # Photo upload logic
│   ├── urgency.js        # Urgency selection logic
│   ├── request.js        # Request creation logic
│   ├── submit.js         # Submission logic
│   ├── response.js       # Kakao response builder
│   └── blockIds.js       # Block ID management
├── database/
│   └── schema.sql        # PostgreSQL schema
├── public/
│   └── index.html        # Admin dashboard
├── logs/                 # Request/response logs
├── docker-compose.yml    # Docker configuration
├── .env                  # Environment variables
└── package.json          # Project configuration
```

### Environment Variables

Configure in `.env` file:

```env
# Server port
PORT=3000

# PostgreSQL connection
DATABASE_URL=postgresql://chatbot_user:chatbot_pass123@localhost:5432/chatbot_repair

# Kakao block IDs (auto-detected from payloads)
KAKAO_BLOCK_ID_LINE=...
KAKAO_BLOCK_ID_FACILITY=...
KAKAO_BLOCK_ID_SYMPTOM=...
KAKAO_BLOCK_ID_PHOTO=...
KAKAO_BLOCK_ID_URGENCY=...
KAKAO_BLOCK_ID_REQUEST=...
KAKAO_BLOCK_ID_SUBMIT=...

# Context settings
KAKAO_REPAIR_CONTEXT_NAME=request
KAKAO_REPAIR_CONTEXT_LIFESPAN=10
```
