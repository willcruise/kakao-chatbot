/**
 * Kakao iOpenBuilder skill utilities for "설비(Equipment) 입력".
 *
 * The equipment name typically arrives in:
 * - payload.action.params (if you configured a parameter on the block)
 * - payload.action.detailParams (entity metadata)
 * - payload.userRequest.utterance (fallback)
 */

const NAVIGATION_KEYWORDS = new Set(["입력 완료", "이전", "다음"]);

const PROMPT_PREFIXES = [
  "라인 선택:",
  "설비 선택:",
  "증상 접수:",
  "긴급도 선택:",
  "사진이 접수되었습니다.",
  "설비명을 입력해 주세요.",
  "증상을 텍스트로 입력해 주세요.",
  "사진을 1장 첨부해 주세요.",
  "긴급도를 선택해 주세요."
];

const NON_FACILITY_PARAM_KEYS = [
  "line",
  "라인",
  "lineLabel",
  "라인명",
  "symptom",
  "증상",
  "urgency",
  "긴급도",
  "우선순위",
  "imageUrl",
  "photoUrl",
  "image",
  "photo"
];

const LINE_LABEL_VALUES = new Set(["A", "B", "C", "A라인", "B라인", "C라인"]);

function normalizeString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function collectNonFacilityValues(payload) {
  const values = new Set();
  const add = (value) => {
    const trimmed = normalizeString(value);
    if (trimmed) values.add(trimmed);
  };

  const params = payload?.action?.params || {};
  for (const key of NON_FACILITY_PARAM_KEYS) {
    add(params[key]);
  }

  const contexts = Array.isArray(payload?.contexts) ? payload.contexts : [];
  for (const ctx of contexts) {
    const ctxParams = ctx?.params;
    if (!ctxParams || typeof ctxParams !== "object") continue;
    for (const key of NON_FACILITY_PARAM_KEYS) {
      add(ctxParams[key]);
    }
  }

  return values;
}

function sanitizeFacilityCandidate(candidate, disallowed) {
  const trimmed = normalizeString(candidate);
  if (!trimmed) return "";
  if (NAVIGATION_KEYWORDS.has(trimmed)) return "";
  if (PROMPT_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) return "";
  if (disallowed.has(trimmed)) return "";
  if (LINE_LABEL_VALUES.has(trimmed)) return "";
  return trimmed;
}

function* enumerateFacilityCandidates(payload) {
  const params = payload?.action?.params || {};
  const detailParams = payload?.action?.detailParams || payload?.detailParams || {};
  const utterance = payload?.userRequest?.utterance;
  const paramKeys = ["facility", "설비", "equipment", "설비명", "facilityName"];

  for (const key of paramKeys) {
    const value = params[key];
    if (typeof value === "string") yield value;

    const detail = detailParams[key];
    if (detail && typeof detail === "object") {
      const detailValue = normalizeString(detail.value);
      if (detailValue) yield detailValue;
      const origin = normalizeString(detail.origin);
      if (origin) yield origin;
    }
  }

  if (typeof utterance === "string") yield utterance;
}

function extractFacilityText(payload) {
  const disallowed = collectNonFacilityValues(payload);

  for (const candidate of enumerateFacilityCandidates(payload)) {
    const sanitized = sanitizeFacilityCandidate(candidate, disallowed);
    if (sanitized) return sanitized;
  }

  return "";
}

module.exports = {
  extractFacilityText
};
