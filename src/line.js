/**
 * Kakao iOpenBuilder skill utilities for "라인 선택" (A/B/C).
 *
 * When user clicks a button in a block, the selected value typically arrives in:
 * - payload.action.params (recommended / most common)
 * - payload.action.detailParams (richer metadata)
 * - payload.userRequest.utterance (fallback)
 */
 
function firstNonEmpty(...candidates) {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "";
}
 
function extractFromDetailParams(detailParams) {
  if (!detailParams || typeof detailParams !== "object") return "";
  // detailParams shape is: { paramName: { origin: "...", value: "...", ... }, ... }
  for (const v of Object.values(detailParams)) {
    const value = v?.value;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
 
/**
 * Normalize any input into "A" | "B" | "C" (or "" if unknown).
 */
function normalizeLineCode(input) {
  if (typeof input !== "string") return "";
  const s = input.trim().toUpperCase();
  if (!s) return "";
 
  // Accept "A", "A라인", "A LINE", etc.
  if (s === "A" || s.startsWith("A")) return "A";
  if (s === "B" || s.startsWith("B")) return "B";
  if (s === "C" || s.startsWith("C")) return "C";
  return "";
}
 
/**
 * Returns the selected line label: "A라인" | "B라인" | "C라인" | "".
 */
function extractLineLabel(payload) {
  const params = payload?.action?.params || {};
  const detailParams = payload?.action?.detailParams || payload?.detailParams;
  const utterance = payload?.userRequest?.utterance;
 
  const raw = firstNonEmpty(
    params.line,
    params.라인,
    params.lineName,
    params.라인명,
    extractFromDetailParams(detailParams),
    utterance
  );
 
  const code = normalizeLineCode(raw);
  return code ? `${code}라인` : "";
}
 
/**
 * Returns the selected line code: "A" | "B" | "C" | "".
 */
function extractLineCode(payload) {
  const label = extractLineLabel(payload);
  return normalizeLineCode(label);
}
 
module.exports = {
  extractLineLabel,
  extractLineCode,
  normalizeLineCode
};

