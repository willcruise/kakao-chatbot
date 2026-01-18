-- 설비 정비 요청 관리 시스템
-- PostgreSQL Schema

-- 요청 테이블
CREATE TABLE IF NOT EXISTS requests (
  id SERIAL PRIMARY KEY,
  receipt_number VARCHAR(50) UNIQUE NOT NULL,

  -- 사용자 정보 (카카오 챗봇)
  user_id VARCHAR(255) NOT NULL,
  user_name VARCHAR(100),

  -- 요청 내용
  line_code VARCHAR(10),
  line_label VARCHAR(50),
  facility VARCHAR(100),
  symptom TEXT,
  urgency VARCHAR(20),
  image_url TEXT,

  -- 상태 관리
  status VARCHAR(20) DEFAULT '신규' CHECK (status IN ('신규', '대기', '작업중', '완료', '지연')),

  -- 작업자 정보
  assigned_to VARCHAR(100),

  -- 작업 결과
  resolution TEXT,
  before_image_url TEXT,
  after_image_url TEXT,

  -- 시간 정보
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  started_at TIMESTAMP,
  completed_at TIMESTAMP
);

-- 처리 이력 테이블
CREATE TABLE IF NOT EXISTS history (
  id SERIAL PRIMARY KEY,
  request_id INTEGER REFERENCES requests(id) ON DELETE CASCADE,

  -- 변경 내용
  status_from VARCHAR(20),
  status_to VARCHAR(20),
  action_type VARCHAR(50),
  comment TEXT,

  -- 작업자 정보
  actor VARCHAR(100),

  -- 시간 정보
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 인덱스 생성
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_created_at ON requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_user_id ON requests(user_id);
CREATE INDEX IF NOT EXISTS idx_requests_receipt_number ON requests(receipt_number);
CREATE INDEX IF NOT EXISTS idx_history_request_id ON history(request_id);
CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);

-- updated_at 자동 업데이트 트리거
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_requests_updated_at BEFORE UPDATE ON requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
