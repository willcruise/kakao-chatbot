const { extractLineCode, extractLineLabel } = require("./line");
const { extractFacilityText } = require("./facility");
const { extractSymptomText } = require("./symptom");
const { extractUrgency } = require("./urgency");
const { parseImageList, getLastImage } = require("./images");

function firstNonEmpty(...candidates) {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "";
}

function extractFromContexts(payload, ...keys) {
  const contexts = Array.isArray(payload?.contexts) ? payload.contexts : [];

  // Helper function to recursively extract value from nested objects/JSON strings
  function deepExtractValue(v, maxDepth = 20) {
    if (maxDepth <= 0) return v; // Prevent infinite recursion

    // If it's an object with 'value' or 'resolvedValue', extract it
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const extracted = v.resolvedValue || v.value;
      if (extracted !== undefined) {
        return deepExtractValue(extracted, maxDepth - 1);
      }
      return v;
    }

    // If it's a JSON string, try to parse and continue extraction
    if (typeof v === "string" && v.trim()) {
      // Try to parse as JSON
      if (v.startsWith("{") || v.startsWith("[")) {
        try {
          const parsed = JSON.parse(v);
          return deepExtractValue(parsed, maxDepth - 1);
        } catch (e) {
          // Not valid JSON, return as is
          return v.trim();
        }
      }
      return v.trim();
    }

    return v;
  }

  for (const ctx of contexts) {
    const params = ctx?.params;
    if (!params || typeof params !== "object") continue;
    for (const k of keys) {
      let v = params[k];
      if (v === undefined || v === null) continue;

      // Recursively extract the value
      const extracted = deepExtractValue(v);

      // If we got a valid string, return it
      if (typeof extracted === "string" && extracted.trim()) {
        return extracted.trim();
      }

      // If we got an array, return it as a JSON string
      if (Array.isArray(extracted) && extracted.length > 0) {
        try {
          return JSON.stringify(extracted);
        } catch (error) {
          // ignore serialization error and continue
        }
      }
    }
  }
  return "";
}

function generateRequestId() {
  const t = Date.now().toString(36).toUpperCase();
  const r = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RR-${t}-${r}`;
}

function buildRepairRequest(payload) {
  const lineCode = firstNonEmpty(
    extractFromContexts(payload, "line"),
    extractLineCode(payload)
  );
  const lineLabel = firstNonEmpty(
    extractFromContexts(payload, "lineLabel"),
    extractLineLabel(payload),
    lineCode ? `${String(lineCode).toUpperCase()}라인` : ""
  );

  const facility = firstNonEmpty(
    extractFromContexts(payload, "facility", "equipment", "설비", "설비명"),
    extractFacilityText(payload)
  );

  const symptom = firstNonEmpty(
    extractFromContexts(payload, "symptom", "증상"),
    extractSymptomText(payload)
  );

  const urgency = firstNonEmpty(
    extractFromContexts(payload, "urgency", "priority", "긴급도", "우선순위"),
    extractUrgency(payload)
  );

  const imageValue = extractFromContexts(payload, "imageUrls", "imageUrl", "photoUrl", "image", "photo");
  const imageUrls = parseImageList(imageValue);
  const imageUrl = getLastImage(imageUrls);

  return {
    id: generateRequestId(),
    line: lineCode,
    lineLabel,
    facility,
    symptom,
    urgency,
    imageUrl,
    imageUrls,
    requestedAt: new Date().toISOString()
  };
}

function buildConfirmationText(req) {
  const parts = [
    "<최종 요청>",
    `공정명: ${req.lineLabel || req.line || "(미입력)"}`,
    `설비명: ${req.facility || "(미입력)"}`,
    `증상: ${req.symptom || "(미입력)"}`,
    `긴급도: ${req.urgency || "(미입력)"}`,
    `사진: ${
      Array.isArray(req.imageUrls) && req.imageUrls.length > 0
        ? `${req.imageUrls.length}장 첨부됨`
        : req.imageUrl
          ? "1장 첨부됨"
          : "없음"
    }`
  ];
  return parts.join("\n");
}

module.exports = {
  buildRepairRequest,
  buildConfirmationText,
  extractFromContexts
};
