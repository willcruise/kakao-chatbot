/**
 * Kakao iOpenBuilder skill utilities for "긴급도" selection.
 *
 * Values: "낮음" | "보통" | "높음" | "매우높음"
 */

function firstNonEmpty(...candidates) {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "";
}

function extractFromDetailParams(detailParams) {
  if (!detailParams || typeof detailParams !== "object") return "";
  for (const v of Object.values(detailParams)) {
    const value = v?.value;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function normalizeUrgency(input) {
  if (typeof input !== "string") return "";
  const s = input.replace(/\s+/g, "").trim();
  if (!s) return "";

  if (s.includes("매우") && s.includes("높")) return "매우높음";
  if (s === "매우높음") return "매우높음";
  if (s.includes("높")) return "높음";
  if (s.includes("보통") || s.includes("중간") || s.includes("일반")) return "보통";
  if (s.includes("낮")) return "낮음";
  return "";
}

function extractUrgency(payload) {
  const params = payload?.action?.params || {};
  const detailParams = payload?.action?.detailParams || payload?.detailParams;
  const utterance = payload?.userRequest?.utterance;

  const raw = firstNonEmpty(
    params.urgency,
    params.priority,
    params.긴급도,
    params.우선순위,
    extractFromDetailParams(detailParams),
    utterance
  );
  return normalizeUrgency(raw);
}

module.exports = {
  extractUrgency,
  normalizeUrgency
};

