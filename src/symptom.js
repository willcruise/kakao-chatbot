/**
 * Kakao iOpenBuilder skill utilities.
 *
 * Skill request payload commonly includes:
 * - userRequest.utterance: user's message text
 * - action.params: parameters (if you configured entities/params on the block)
 * - detailParams: richer parameter metadata
 */

function firstNonEmpty(...candidates) {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "";
}

function extractSymptomText(payload) {
  // Common field: user's utterance in the chat.
  const utterance = payload?.userRequest?.utterance;

  // If the block is configured with a parameter name (e.g. "symptom"), it usually lands here.
  const params = payload?.action?.params || {};

  // Some builders use Korean keys; support a couple of reasonable fallbacks.
  const fromParams = firstNonEmpty(params.symptom, params.증상, params.text);
  if (fromParams) return fromParams;

  // If you removed mandatory params and rely on free text, fall back to utterance,
  // but avoid treating navigation/button texts as a symptom.
  const u = typeof utterance === "string" ? utterance.trim() : "";
  if (!u) return "";
  if (u === "입력 완료" || u === "이전" || u === "다음") return "";
  return u;
}

function buildSimpleTextResponse(text, data = undefined) {
  const response = {
    version: "2.0",
    template: {
      outputs: [
        {
          simpleText: { text }
        }
      ]
    }
  };

  // For "스킬데이터로 사용" blocks: expose the visible text as data.text
  // so the block can render it via {{data.text}}.
  const mergedData =
    data && typeof data === "object" && !Array.isArray(data) ? { ...data, text } : { text };
  response.data = mergedData;

  return response;
}

/**
 * Builds a Kakao "context control" object.
 * Note: Kakao only applies context updates for Output Contexts that already exist on the block.
 * See: https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/apply_skill_to_block#use_response_settings_as_skill
 */
function buildContextControl(name, params = {}, lifeSpan = 5) {
  if (!name || typeof name !== "string") return undefined;
  return {
    values: [
      {
        name,
        lifeSpan,
        params
      }
    ]
  };
}

module.exports = {
  extractSymptomText,
  buildSimpleTextResponse,
  buildContextControl
};
