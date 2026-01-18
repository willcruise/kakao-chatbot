/**
 * Kakao Skill Response Builders
 *
 * Build rich responses with buttons, cards, and block transitions.
 * Documentation: https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/answer_json_format
 */

/**
 * Build a basic skill response structure
 */
function buildBaseResponse(data = {}) {
  return {
    version: "2.0",
    template: {
      outputs: []
    },
    data: data || {}
  };
}

/**
 * Add simpleText output to response
 */
function addSimpleText(response, text) {
  response.template.outputs.push({
    simpleText: { text }
  });
  return response;
}

/**
 * Add simpleImage output to response
 */
function addSimpleImage(response, imageUrl, altText = "") {
  response.template.outputs.push({
    simpleImage: {
      imageUrl,
      altText
    }
  });
  return response;
}

/**
 * Add basicCard output to response
 */
function addBasicCard(response, { title, description, thumbnail = null, buttons = [] }) {
  const card = {
    basicCard: {
      title,
      description
    }
  };

  if (thumbnail) {
    card.basicCard.thumbnail = {
      imageUrl: thumbnail
    };
  }

  if (buttons && buttons.length > 0) {
    card.basicCard.buttons = buttons.map(btn => ({
      action: btn.action || "block",
      label: btn.label,
      blockId: btn.blockId,
      messageText: btn.messageText,
      extra: btn.extra
    }));
  }

  response.template.outputs.push(card);
  return response;
}

/**
 * Add quickReplies (buttons) to response
 */
function addQuickReplies(response, buttons) {
  if (!buttons || buttons.length === 0) return response;

  response.template.quickReplies = buttons.map(btn => ({
    action: btn.action || "block",
    label: btn.label,
    blockId: btn.blockId,
    messageText: btn.messageText,
    extra: btn.extra
  }));

  return response;
}

/**
 * Build a simple text response with optional buttons
 */
function buildTextResponse(text, buttons = [], data = {}) {
  const response = buildBaseResponse({ ...data, text });
  addSimpleText(response, text);

  if (buttons && buttons.length > 0) {
    addQuickReplies(response, buttons);
  }

  return response;
}

/**
 * Build a response that includes an image and optional text
 */
function buildImageTextResponse({ imageUrl, imageUrls = [], altText = "", text = "" }, buttons = [], data = {}) {
  const response = buildBaseResponse(data);
  const urls = [];

  if (text) {
    addSimpleText(response, text);
  }

  if (Array.isArray(imageUrls)) {
    for (const url of imageUrls) {
      if (typeof url === "string" && url.trim()) {
        const normalized = url.trim();
        if (!urls.includes(normalized)) {
          urls.push(normalized);
        }
      }
    }
  }

  if (typeof imageUrl === "string" && imageUrl.trim()) {
    const normalized = imageUrl.trim();
    if (!urls.includes(normalized)) {
      urls.push(normalized);
    }
  }

  if (urls.length === 1) {
    const singleAlt = altText || text || "이미지";
    addSimpleImage(response, urls[0], singleAlt);
  } else if (urls.length > 1) {
    response.template.outputs.push({
      carousel: {
        type: "basicCard",
        items: urls.map((url, index) => {
          const label = altText ? `${altText} ${index + 1}` : `사진 ${index + 1}`;
          return {
            title: label,
            description: altText || text || "",
            thumbnail: {
              imageUrl: url
            }
          };
        })
      }
    });
  }

  if (buttons && buttons.length > 0) {
    addQuickReplies(response, buttons);
  }
  return response;
}

/**
 * Build a card response with optional buttons
 */
function buildCardResponse(card, buttons = [], data = {}) {
  const response = buildBaseResponse(data);
  addBasicCard(response, card);

  if (buttons && buttons.length > 0) {
    addQuickReplies(response, buttons);
  }

  return response;
}

/**
 * Create a "Next" button that goes to a specific block
 */
function createNextButton(blockId, label = "다음") {
  if (!blockId) return null;
  return {
    action: "block",
    label,
    blockId,
    messageText: label
  };
}

/**
 * Create a "Previous" button that goes to a specific block
 */
function createPrevButton(blockId, label = "이전", resetTo = null) {
  if (!blockId) return null;
  const btn = {
    action: "block",
    label,
    blockId,
    messageText: label
  };

  if (resetTo) {
    btn.extra = { resetTo };
  }

  return btn;
}

/**
 * Create a button for block navigation
 */
function createBlockButton(label, blockId, messageText = null, extra = null) {
  const btn = {
    action: "block",
    label,
    blockId,
    messageText: messageText || label
  };

  if (extra) {
    btn.extra = extra;
  }

  return btn;
}

/**
 * Create a message button (sends message without block transition)
 */
function createMessageButton(label, messageText = null) {
  return {
    action: "message",
    label,
    messageText: messageText || label
  };
}

/**
 * Build context control for Output Context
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

/**
 * Append context control to response
 */
function appendContextControl(response, contextControl) {
  if (!contextControl) return response;
  if (!response.context) {
    response.context = contextControl;
    return response;
  }
  const existingValues = Array.isArray(response.context?.values)
    ? response.context.values
    : [];
  const newValues = Array.isArray(contextControl?.values) ? contextControl.values : [];
  response.context = { values: [...existingValues, ...newValues] };
  return response;
}

module.exports = {
  buildBaseResponse,
  addSimpleText,
  addSimpleImage,
  addBasicCard,
  addQuickReplies,
  buildTextResponse,
  buildImageTextResponse,
  buildCardResponse,
  createNextButton,
  createPrevButton,
  createBlockButton,
  createMessageButton,
  buildContextControl,
  appendContextControl
};
