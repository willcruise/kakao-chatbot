/**
 * PostgreSQL Database Connection
 */

const { Pool } = require("pg");
const { parseImageList, stringifyImageList } = require("./images");

// Create connection pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

// Test connection
pool.on("connect", () => {
  console.log("✓ Connected to PostgreSQL database");
});

pool.on("error", (err) => {
  console.error("✗ PostgreSQL connection error:", err);
});

/**
 * 요청 저장
 */
async function createRequest(data) {
  const query = `
    INSERT INTO requests (
      receipt_number, user_id, user_name,
      line_code, line_label, facility, symptom, urgency, image_url,
      status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    RETURNING *
  `;

  const normalizedImages = parseImageList(data.imageUrls || data.imageUrl);

  const values = [
    data.receiptNumber,
    data.userId,
    data.userName || null,
    data.line || null,
    data.lineLabel || null,
    data.facility || null,
    data.symptom || null,
    data.urgency || null,
    normalizedImages.length > 0 ? stringifyImageList(normalizedImages) : null,
    "신규"
  ];

  const result = await pool.query(query, values);

  // 이력 추가
  await addHistory({
    requestId: result.rows[0].id,
    statusTo: "신규",
    actionType: "접수",
    comment: "챗봇을 통한 자동 접수"
  });

  return result.rows[0];
}

/**
 * 요청 목록 조회
 */
async function getRequests(filters = {}) {
  let query = `
    SELECT
      id, receipt_number, user_id, user_name,
      line_code, line_label, facility, symptom, urgency, image_url,
      status, assigned_to,
      created_at, updated_at, started_at, completed_at
    FROM requests
    WHERE 1=1
  `;

  const values = [];
  let paramCount = 1;

  if (filters.status) {
    query += ` AND status = $${paramCount}`;
    values.push(filters.status);
    paramCount++;
  }

  if (filters.lineCode) {
    query += ` AND line_code = $${paramCount}`;
    values.push(filters.lineCode);
    paramCount++;
  }

  if (filters.startDate) {
    query += ` AND created_at >= $${paramCount}`;
    values.push(filters.startDate);
    paramCount++;
  }

  if (filters.endDate) {
    query += ` AND created_at <= $${paramCount}`;
    values.push(filters.endDate);
    paramCount++;
  }

  query += ` ORDER BY created_at DESC`;

  if (filters.limit) {
    query += ` LIMIT $${paramCount}`;
    values.push(filters.limit);
    paramCount++;
  }

  const result = await pool.query(query, values);
  return result.rows;
}

/**
 * 요청 상세 조회
 */
async function getRequestById(id) {
  const query = `
    SELECT * FROM requests WHERE id = $1
  `;
  const result = await pool.query(query, [id]);
  return result.rows[0];
}

/**
 * 요청 상세 조회 (receipt_number로)
 */
async function getRequestByReceiptNumber(receiptNumber) {
  const query = `
    SELECT * FROM requests WHERE receipt_number = $1
  `;
  const result = await pool.query(query, [receiptNumber]);
  return result.rows[0];
}

/**
 * 요청 상태 업데이트
 */
async function updateRequestStatus(id, status, actor = "시스템", comment = null) {
  // 현재 상태 조회
  const current = await getRequestById(id);
  if (!current) {
    throw new Error("Request not found");
  }

  // 상태 업데이트
  const updateFields = ["status = $1"];
  const values = [status, id];
  let paramCount = 2;

  if (status === "작업중" && !current.started_at) {
    updateFields.push(`started_at = CURRENT_TIMESTAMP`);
  }

  if (status === "완료" && !current.completed_at) {
    updateFields.push(`completed_at = CURRENT_TIMESTAMP`);
  }

  const query = `
    UPDATE requests
    SET ${updateFields.join(", ")}
    WHERE id = $${paramCount}
    RETURNING *
  `;

  const result = await pool.query(query, values);

  // 이력 추가
  await addHistory({
    requestId: id,
    statusFrom: current.status,
    statusTo: status,
    actionType: "상태 변경",
    comment: comment || `${current.status} → ${status}`,
    actor
  });

  return result.rows[0];
}

/**
 * 요청 업데이트 (일반)
 */
async function updateRequest(id, data) {
  const fields = [];
  const values = [];
  let paramCount = 1;

  if (data.assignedTo !== undefined) {
    fields.push(`assigned_to = $${paramCount++}`);
    values.push(data.assignedTo);
  }

  if (data.resolution !== undefined) {
    fields.push(`resolution = $${paramCount++}`);
    values.push(data.resolution);
  }

  if (data.beforeImageUrl !== undefined) {
    fields.push(`before_image_url = $${paramCount++}`);
    values.push(data.beforeImageUrl);
  }

  if (data.afterImageUrl !== undefined) {
    fields.push(`after_image_url = $${paramCount++}`);
    values.push(data.afterImageUrl);
  }

  if (fields.length === 0) {
    return await getRequestById(id);
  }

  values.push(id);

  const query = `
    UPDATE requests
    SET ${fields.join(", ")}
    WHERE id = $${paramCount}
    RETURNING *
  `;

  const result = await pool.query(query, values);
  return result.rows[0];
}

/**
 * 처리 이력 추가
 */
async function addHistory(data) {
  const query = `
    INSERT INTO history (
      request_id, status_from, status_to, action_type, comment, actor
    ) VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
  `;

  const values = [
    data.requestId,
    data.statusFrom || null,
    data.statusTo || null,
    data.actionType,
    data.comment || null,
    data.actor || "시스템"
  ];

  const result = await pool.query(query, values);
  return result.rows[0];
}

/**
 * 처리 이력 조회
 */
async function getHistoryByRequestId(requestId) {
  const query = `
    SELECT * FROM history
    WHERE request_id = $1
    ORDER BY created_at DESC
  `;

  const result = await pool.query(query, [requestId]);
  return result.rows;
}

/**
 * 통계 조회
 */
async function getStats(filters = {}) {
  let query = `
    SELECT
      status,
      COUNT(*) as count
    FROM requests
    WHERE 1=1
  `;

  const values = [];
  let paramCount = 1;

  if (filters.startDate) {
    query += ` AND created_at >= $${paramCount}`;
    values.push(filters.startDate);
    paramCount++;
  }

  if (filters.endDate) {
    query += ` AND created_at <= $${paramCount}`;
    values.push(filters.endDate);
    paramCount++;
  }

  query += ` GROUP BY status`;

  const result = await pool.query(query, values);

  // 모든 상태에 대한 카운트 초기화
  const stats = {
    신규: 0,
    대기: 0,
    작업중: 0,
    완료: 0,
    지연: 0
  };

  result.rows.forEach(row => {
    stats[row.status] = parseInt(row.count);
  });

  return stats;
}

module.exports = {
  pool,
  createRequest,
  getRequests,
  getRequestById,
  getRequestByReceiptNumber,
  updateRequestStatus,
  updateRequest,
  addHistory,
  getHistoryByRequestId,
  getStats
};
