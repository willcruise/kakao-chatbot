/**
 * Block ID constants (set these to your OpenBuilder block IDs).
 *
 * Defaults come from env vars, but can be overridden at runtime when the
 * Kakao server sends block IDs inside the JSON payload (e.g. via clientExtra).
 */

const DEFAULT_BLOCK_IDS = Object.freeze({
  // Flow: line -> facility -> symptom -> photo -> urgency -> request -> submit

  // Individual block IDs
  LINE: process.env.KAKAO_BLOCK_ID_LINE || "",
  FACILITY: process.env.KAKAO_BLOCK_ID_FACILITY || "",
  SYMPTOM: process.env.KAKAO_BLOCK_ID_SYMPTOM || "",
  PHOTO: process.env.KAKAO_BLOCK_ID_PHOTO || "",
  URGENCY: process.env.KAKAO_BLOCK_ID_URGENCY || "",
  REQUEST: process.env.KAKAO_BLOCK_ID_REQUEST || "",
  SUBMIT: process.env.KAKAO_BLOCK_ID_SUBMIT || "",

  // Next block transitions
  NEXT_AFTER_LINE: process.env.KAKAO_BLOCK_ID_FACILITY || "",
  NEXT_AFTER_FACILITY: process.env.KAKAO_BLOCK_ID_SYMPTOM || "",
  NEXT_AFTER_SYMPTOM: process.env.KAKAO_BLOCK_ID_PHOTO || "",
  NEXT_AFTER_PHOTO: process.env.KAKAO_BLOCK_ID_URGENCY || "",
  NEXT_AFTER_URGENCY: process.env.KAKAO_BLOCK_ID_REQUEST || "",
  NEXT_AFTER_REQUEST: process.env.KAKAO_BLOCK_ID_SUBMIT || ""
});

let currentBlockIds = { ...DEFAULT_BLOCK_IDS };

const BLOCK_ID_ALIASES = (() => {
  const entries = [
    ["LINE", ["LINE", "line", "lineBlockId", "blockIdLine", "kakaoBlockIdLine", "KAKAO_BLOCK_ID_LINE"]],
    ["FACILITY", ["FACILITY", "facility", "facilityBlockId", "blockIdFacility", "kakaoBlockIdFacility", "KAKAO_BLOCK_ID_FACILITY"]],
    ["SYMPTOM", ["SYMPTOM", "symptom", "symptomBlockId", "blockIdSymptom", "kakaoBlockIdSymptom", "KAKAO_BLOCK_ID_SYMPTOM"]],
    ["PHOTO", ["PHOTO", "photo", "photoBlockId", "blockIdPhoto", "kakaoBlockIdPhoto", "KAKAO_BLOCK_ID_PHOTO"]],
    ["URGENCY", ["URGENCY", "urgency", "urgencyBlockId", "blockIdUrgency", "kakaoBlockIdUrgency", "KAKAO_BLOCK_ID_URGENCY"]],
    ["REQUEST", ["REQUEST", "request", "requestBlockId", "blockIdRequest", "kakaoBlockIdRequest", "KAKAO_BLOCK_ID_REQUEST"]],
    ["SUBMIT", ["SUBMIT", "submit", "submitBlockId", "blockIdSubmit", "kakaoBlockIdSubmit", "KAKAO_BLOCK_ID_SUBMIT"]],
    ["NEXT_AFTER_LINE", ["NEXT_AFTER_LINE", "nextAfterLine", "next_after_line"]],
    ["NEXT_AFTER_FACILITY", ["NEXT_AFTER_FACILITY", "nextAfterFacility", "next_after_facility"]],
    ["NEXT_AFTER_SYMPTOM", ["NEXT_AFTER_SYMPTOM", "nextAfterSymptom", "next_after_symptom"]],
    ["NEXT_AFTER_PHOTO", ["NEXT_AFTER_PHOTO", "nextAfterPhoto", "next_after_photo"]],
    ["NEXT_AFTER_URGENCY", ["NEXT_AFTER_URGENCY", "nextAfterUrgency", "next_after_urgency"]],
    ["NEXT_AFTER_REQUEST", ["NEXT_AFTER_REQUEST", "nextAfterRequest", "next_after_request"]]
  ];

  const map = new Map();
  for (const [canonical, aliases] of entries) {
    for (const alias of aliases) {
      map.set(alias.toLowerCase(), canonical);
    }
  }
  return map;
})();

function normalizeBlockId(value) {
  return typeof value === "string" ? value.trim() : "";
}

function aliasToCanonical(key) {
  if (typeof key !== "string") return undefined;
  return BLOCK_ID_ALIASES.get(key.toLowerCase());
}

function maybeUpdateBlockIds(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;

  let mutated = false;
  const next = { ...currentBlockIds };

  for (const [rawKey, rawValue] of Object.entries(candidate)) {
    const canonicalKey = aliasToCanonical(rawKey);
    if (!canonicalKey) continue;
    const value = normalizeBlockId(rawValue);
    if (!value) continue;
    if (next[canonicalKey] === value) continue;
    next[canonicalKey] = value;
    mutated = true;
  }

  if (mutated) {
    currentBlockIds = next;
  }
}

function collectBlockIdCandidates(payload) {
  const candidates = [];
  const addIfObject = (obj) => {
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      candidates.push(obj);
    }
  };

  // Check userRequest.block first (Kakao's actual format)
  addIfObject(payload?.userRequest?.block);
  addIfObject(payload?.block);

  addIfObject(payload?.blockIds);
  addIfObject(payload?.action?.clientExtra?.blockIds);
  addIfObject(payload?.action?.params?.blockIds);
  addIfObject(payload?.bot?.properties?.blockIds);

  const contexts = Array.isArray(payload?.contexts) ? payload.contexts : [];
  for (const ctx of contexts) {
    addIfObject(ctx?.params?.blockIds);
  }

  return candidates;
}

function updateBlockIdsFromPayload(payload) {
  for (const candidate of collectBlockIdCandidates(payload || {})) {
    maybeUpdateBlockIds(candidate);
  }
  return getBlockIds();
}

function getBlockIds() {
  return { ...currentBlockIds };
}

module.exports = {
  getBlockIds,
  updateBlockIdsFromPayload
};
