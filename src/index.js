require("dotenv").config();

const express = require("express");
const morgan = require("morgan");
const fs = require("fs");
const path = require("path");

const { extractSymptomText } = require("./symptom");
const { extractLineCode, extractLineLabel } = require("./line");
const { extractFromContexts } = require("./request");
const { extractFacilityText } = require("./facility");
const { extractUrgency } = require("./urgency");
const { getBlockIds, updateBlockIdsFromPayload } = require("./blockIds");
const { buildSubmissionData, buildSubmissionConfirmation } = require("./submit");
const {
  parseImageList,
  stringifyImageList,
  getLastImage,
  collectImageUrlsFromPayload
} = require("./images");
const { mirrorImageUrls, ensureUploadsDir } = require("./storage");
const {
  addSessionImages,
  getSessionImages,
  clearSessionImages
} = require("./sessionImages");
const {
  buildBaseResponse,
  addSimpleText,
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
} = require("./response");

const app = express();

// Serve static files from public directory
app.use(express.static(path.join(__dirname, "..", "public")));

// Serve stored uploads
const uploadsDir = ensureUploadsDir();
app.use("/uploads", express.static(uploadsDir));

// Filter out bot/scanner requests from logs
app.use(morgan("dev", {
  skip: (req, res) => {
    // Skip logging for common bot scan attempts
    return req.path.endsWith('.php') ||
           req.path.includes('admin') ||
           req.path.includes('.env') ||
           req.path.includes('wp-');
  }
}));

app.use(express.json({ limit: "1mb" }));

// Create logs directory if it doesn't exist
const logsDir = path.join(__dirname, "..", "logs");
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Function to write JSON log to file
function writeJsonLog(type, data) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `${timestamp}_${type}.json`;
  const filepath = path.join(logsDir, filename);
  fs.writeFileSync(filepath, JSON.stringify(data, null, 2), "utf8");
  return filename;
}

// Log incoming payloads for debugging
app.use((req, res, next) => {
  if (req.path.startsWith("/kakao/")) {
    const blockId = req.body?.userRequest?.block?.id || req.body?.block?.id;
    const blockName = req.body?.userRequest?.block?.name || req.body?.block?.name;
    const utterance = req.body?.userRequest?.utterance;

    const logData = {
      timestamp: new Date().toISOString(),
      path: req.path,
      blockId,
      blockName,
      utterance,
      payload: req.body
    };

    const filename = writeJsonLog("request", logData);

    console.log("\n=== Incoming Request ===");
    console.log("Path:", req.path);
    console.log("Block:", blockName, `(${blockId})`);
    console.log("Utterance:", utterance);
    console.log("Log:", filename);
    console.log("========================\n");
  }
  next();
});

// Log outgoing responses for debugging
app.use((req, res, next) => {
  if (req.path.startsWith("/kakao/")) {
    const originalJson = res.json;
    res.json = function(data) {
      const logData = {
        timestamp: new Date().toISOString(),
        path: req.path,
        response: data
      };

      const filename = writeJsonLog("response", logData);

      console.log("=== Response ===");
      console.log("Log:", filename);
      console.log("================\n");
      return originalJson.call(this, data);
    };
  }
  next();
});

function getContextParams(payload, contextName) {
  if (!contextName) return {};
  const contexts = Array.isArray(payload?.contexts) ? payload.contexts : [];
  for (const ctx of contexts) {
    const name = ctx?.name || ctx?.context?.name;
    if (name !== contextName) continue;
    const params = ctx?.params;
    if (params && typeof params === "object" && !Array.isArray(params)) return params;
    return {};
  }
  return {};
}

function buildMergedContextControl(payload, contextName, deltaParams, lifeSpan) {
  if (!contextName) return undefined;

  // extractFromContexts를 사용해서 기존 값들을 깨끗하게 추출
  const { extractFromContexts } = require("./request");
  const existing = getContextParams(payload, contextName);
  const skipKeys = new Set(["image", "photo", "images"]);

  // 모든 기존 key에 대해 깨끗한 값 추출
  const cleanExisting = {};
  for (const key of Object.keys(existing || {})) {
    if (skipKeys.has(key)) continue;
    const cleanValue = extractFromContexts(payload, key);
    if (cleanValue) {
      cleanExisting[key] = cleanValue;  // 깨끗한 string 값만 저장
    }
  }

  // 깨끗한 기존 값 + 새 값 merge
  const merged = { ...cleanExisting, ...(deltaParams || {}) };
  return buildContextControl(contextName, merged, lifeSpan);
}

function appendSharedContext(payload, response, deltaParams = undefined, lifeSpan = undefined) {
  const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
  const sharedContextLifeSpan =
    typeof lifeSpan === "number"
      ? lifeSpan
      : process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
        ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
        : 10;

  const sharedContext = buildMergedContextControl(
    payload,
    sharedContextName,
    deltaParams || {},
    sharedContextLifeSpan
  );
  appendContextControl(response, sharedContext);
}

function buildClearedContextControl(payload, contextName, keysToClear, lifeSpan) {
  if (!contextName) return undefined;
  const existing = getContextParams(payload, contextName);
  const next = { ...existing };
  for (const k of keysToClear || []) {
    delete next[k];
  }
  return buildContextControl(contextName, next, lifeSpan);
}

function normalizeRequestRow(row) {
  if (!row || typeof row !== "object") return row;
  const imageList = parseImageList(row.image_url || row.imageUrls || row.imageUrl);
  return {
    ...row,
    image_urls: imageList,
    image_url: imageList.length > 0 ? imageList[imageList.length - 1] : ""
  };
}

function getClientExtra(payload) {
  const extra = payload?.action?.clientExtra;
  return extra && typeof extra === "object" ? extra : {};
}

function getResetTo(payload) {
  const extra = getClientExtra(payload);
  const params = payload?.action?.params || {};
  const v =
    (typeof extra.resetTo === "string" && extra.resetTo) ||
    (typeof params.resetTo === "string" && params.resetTo) ||
    "";
  return v.trim().toLowerCase();
}

function applyResetIfRequested(payload, response) {
  const resetTo = getResetTo(payload);
  if (!resetTo) return;

  // Clear the target step's value + any downstream fields.
  const clearKeysByStep = {
    line: [
      "line",
      "lineLabel",
      "facility",
      "symptom",
      "image",
      "photo",
      "imageUrl",
      "imageUrls",
      "urgency",
      "repairRequest"
    ],
    facility: ["facility", "symptom", "image", "photo", "imageUrl", "imageUrls", "urgency", "repairRequest"],
    symptom: ["symptom", "image", "photo", "imageUrl", "imageUrls", "urgency", "repairRequest"],
    photo: ["image", "photo", "imageUrl", "imageUrls", "urgency", "repairRequest"],
    urgency: ["urgency", "repairRequest"],
    request: ["repairRequest"]
  };

  const keysToClear = clearKeysByStep[resetTo];
  if (!keysToClear) return;

  const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
  const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
    ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
    : 10;
  const cleared = buildClearedContextControl(
    payload,
    sharedContextName,
    keysToClear,
    sharedContextLifeSpan
  );
  appendContextControl(response, cleared);
}


app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    buildId: process.env.BUILD_ID || "local",
    startedAt: process.env.STARTED_AT || "unknown"
  });
});

app.get("/debug/blockids", (req, res) => {
  const blockIds = getBlockIds();
  res.status(200).json({
    message: "Current Block IDs Configuration",
    blockIds,
    check: {
      LINE: blockIds.LINE ? "✓ Configured" : "✗ Missing",
      FACILITY: blockIds.FACILITY ? "✓ Configured" : "✗ Missing",
      SYMPTOM: blockIds.SYMPTOM ? "✓ Configured" : "✗ Missing",
      PHOTO: blockIds.PHOTO ? "✓ Configured" : "✗ Missing",
      URGENCY: blockIds.URGENCY ? "✓ Configured" : "✗ Missing",
      REQUEST: blockIds.REQUEST ? "✓ Configured" : "✗ Missing"
    }
  });
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "증상입력블록"
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/symptom
 * - Required parameter: symptom (되묻기 질문)
 * - Bot response: "다음", "이전" buttons
 * - This skill saves symptom or clears it if "이전" clicked
 */
app.post("/kakao/symptom", (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  const utterance = payload?.userRequest?.utterance;
  const symptomText = extractSymptomText(payload);

  // Check for facility from clientExtra (fallback) and context (primary)
  const { extractFromContexts } = require("./request");
  const clientExtra = payload?.action?.clientExtra || {};

  const facilityFromContext = extractFromContexts(payload, "facility", "equipment", "설비") || "";
  const facilityFromExtra = clientExtra.facility || "";
  const facility = facilityFromContext || facilityFromExtra;

  // Simple response with empty text - admin center handles UI
  const response = {
    version: "2.0",
    template: {
      outputs: [
        {
          simpleText: {
            text: ""
          }
        }
      ]
    }
  };

  // Check if "이전" button was clicked - clear symptom
  if (utterance === "이전") {
    // Clear symptom from context (keeping other clean values)
    const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
    const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
      ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
      : 10;

    // Extract clean values and remove symptom
    const existingParams = getContextParams(payload, sharedContextName);
    const cleanRemaining = {};
    for (const key of Object.keys(existingParams || {})) {
      if (key === "symptom") continue;  // symptom 제외
      const cleanValue = extractFromContexts(payload, key);
      if (cleanValue) {
        cleanRemaining[key] = cleanValue;
      }
    }

    const clearedContext = buildContextControl(
      sharedContextName,
      cleanRemaining,
      sharedContextLifeSpan
    );
    appendContextControl(response, clearedContext);
  } else {
    // Save symptom and facility (context 우선, clientExtra는 fallback) to context
    const dataToSave = {};
    if (facility) dataToSave.facility = facility;
    if (symptomText) dataToSave.symptom = symptomText;

    if (Object.keys(dataToSave).length > 0) {
      appendSharedContext(payload, response, dataToSave);
    } else {
      appendSharedContext(payload, response);
    }
  }

  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "공정 입력 블록" (라인 선택)
 *
 * - URL: {BASE_URL}/kakao/line
 * - Initializes new request by clearing all previous context
 * - Saves selected line to fresh context
 */
app.post("/kakao/line", (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  const lineCode = extractLineCode(payload); // "A" | "B" | "C" | ""
  const lineLabel = extractLineLabel(payload); // "A라인" | "B라인" | "C라인" | ""

  // Simple response with empty text - admin center handles UI
  const response = {
    version: "2.0",
    template: {
      outputs: [
        {
          simpleText: {
            text: ""
          }
        }
      ]
    }
  };

  // Initialize new request - clear all previous context and start fresh
  const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
  const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
    ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
    : 10;

  // Clear any previously stored session images
  const userId =
    payload?.userRequest?.user?.id ||
    payload?.userRequest?.user?.properties?.botUserKey ||
    payload?.userRequest?.user?.properties?.bot_user_key ||
    "anonymous";
  clearSessionImages(userId);

  // Create a fresh context containing only the selected line (replaces old context)
  const freshContext = buildContextControl(
    sharedContextName,
    lineCode ? { line: lineCode, lineLabel } : {},
    sharedContextLifeSpan
  );
  response.context = freshContext;  // 직접 할당으로 이전 context 완전 교체

  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "설비 입력"
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/facility
 * - Bot response and buttons are configured in admin center
 * - This skill only saves the selected facility to context
 */
app.post("/kakao/facility", (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  const utterance = payload?.userRequest?.utterance;
  const facilityText = extractFacilityText(payload);

  // Simple response with empty text - admin center handles UI
  const response = {
    version: "2.0",
    template: {
      outputs: [
        {
          simpleText: {
            text: ""
          }
        }
      ]
    }
  };

  // Check if "이전" button was clicked - go back to line selection
  if (utterance === "이전") {
    // Clear facility only, keep line information (with clean values)
    const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
    const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
      ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
      : 10;

    // Extract clean values and remove facility
    const { extractFromContexts } = require("./request");
    const existingParams = getContextParams(payload, sharedContextName);
    const cleanRemaining = {};
    for (const key of Object.keys(existingParams || {})) {
      if (key === "facility") continue;  // facility 제외
      const cleanValue = extractFromContexts(payload, key);
      if (cleanValue) {
        cleanRemaining[key] = cleanValue;
      }
    }

    const clearedContext = buildContextControl(
      sharedContextName,
      cleanRemaining,
      sharedContextLifeSpan
    );
    appendContextControl(response, clearedContext);
  } else {
    // Check if utterance is a line selection (A라인, B라인, C라인)
    let lineCode = "";
    let lineLabel = "";
    if (utterance === "A라인" || utterance === "A") {
      lineCode = "A";
      lineLabel = "A라인";
    } else if (utterance === "B라인" || utterance === "B") {
      lineCode = "B";
      lineLabel = "B라인";
    } else if (utterance === "C라인" || utterance === "C") {
      lineCode = "C";
      lineLabel = "C라인";
    }

    // Save both line and facility to context
    const dataToSave = {};
    if (lineCode) {
      dataToSave.line = lineCode;
      dataToSave.lineLabel = lineLabel;
    }
    if (facilityText) {
      dataToSave.facility = facilityText;
    }

    if (Object.keys(dataToSave).length > 0) {
      appendSharedContext(payload, response, dataToSave);
    } else {
      appendSharedContext(payload, response);
    }
  }

  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "긴급도 지정"
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/urgency
 * - Bot response with buttons: 낮음/보통/높음/매우높음/이전
 * - This skill saves urgency or clears it if "이전" clicked
 */
app.post("/kakao/urgency", (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  const utterance = payload?.userRequest?.utterance;
  const urgency = extractUrgency(payload); // "낮음" | "보통" | "높음" | "매우높음" | ""

  // Simple response with empty text - admin center handles UI
  const response = {
    version: "2.0",
    template: {
      outputs: [
        {
          simpleText: {
            text: ""
          }
        }
      ]
    }
  };

  // Check if "이전" button was clicked - clear urgency
  if (utterance === "이전") {
    // Clear urgency from context (keeping other clean values)
    const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
    const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
      ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
      : 10;

    // Extract clean values and remove urgency
    const { extractFromContexts } = require("./request");
    const existingParams = getContextParams(payload, sharedContextName);
    const cleanRemaining = {};
    for (const key of Object.keys(existingParams || {})) {
      if (key === "urgency") continue;  // urgency 제외
      const cleanValue = extractFromContexts(payload, key);
      if (cleanValue) {
        cleanRemaining[key] = cleanValue;
      }
    }

    const clearedContext = buildContextControl(
      sharedContextName,
      cleanRemaining,
      sharedContextLifeSpan
    );
    appendContextControl(response, clearedContext);
  } else if (urgency) {
    // Save urgency to context
    appendSharedContext(payload, response, { urgency });
  } else {
    appendSharedContext(payload, response);
  }

  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "사진 입력" (이미지 업로드/첨부)
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/photo
 * - Bot response: "다음", "사진 추가", "다시입력", "이전"
 * - Users attach images via chat and press buttons to proceed
 *
 * NOTE:
 * - Image URL comes from payload.userRequest.params.media.url
 */
app.post("/kakao/photo", async (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  const utterance = payload?.userRequest?.utterance;

  const blockIds = getBlockIds();
  const nextBlockId =
    blockIds.NEXT_AFTER_PHOTO ||
    blockIds.URGENCY ||
    blockIds.REQUEST ||
    "";

  const photoBlockId =
    blockIds.PHOTO ||
    payload?.userRequest?.block?.id ||
    payload?.block?.id ||
    "";
  const prevBlockId =
    blockIds.SYMPTOM ||
    blockIds.NEXT_AFTER_SYMPTOM ||
    blockIds.FACILITY ||
    "";
  const userId =
    payload?.userRequest?.user?.id ||
    payload?.userRequest?.user?.properties?.botUserKey ||
    payload?.userRequest?.user?.properties?.bot_user_key ||
    "anonymous";

  const isValidBlockId = (value) => typeof value === "string" && value.trim().length > 0;
  const buildQuickReplies = () => {
    const replies = [];
    if (isValidBlockId(nextBlockId)) {
      replies.push(createBlockButton("다음", nextBlockId, "다음"));
    } else {
      replies.push(createMessageButton("다음", "다음"));
    }
    if (isValidBlockId(photoBlockId)) {
      replies.push(createBlockButton("사진 추가", photoBlockId, "사진 추가"));
    } else {
      replies.push(createMessageButton("사진 추가", "사진 추가"));
    }
    replies.push(createMessageButton("다시입력", "다시입력"));
    if (isValidBlockId(prevBlockId)) {
      replies.push(createPrevButton(prevBlockId, "이전", "symptom"));
    } else {
      replies.push(createMessageButton("이전", "이전"));
    }
    return replies;
  };
  const buildQuickRepliesOnlyResponse = (quickReplies) => {
    const response = buildBaseResponse();
    addSimpleText(response, "");
    addQuickReplies(response, quickReplies);
    return response;
  };
  const buildCarouselResponse = (message, images, quickReplies) => {
    const response = buildBaseResponse();
    if (message) {
      addSimpleText(response, message);
    }
    if (Array.isArray(images) && images.length > 0) {
      response.template.outputs.push({
        carousel: {
          type: "basicCard",
          items: images.map((url, index) => ({
            title: `사진 ${index + 1}`,
            description: "",
            thumbnail: {
              imageUrl: url
            }
          }))
        }
      });
    }
    addQuickReplies(response, quickReplies);
    return response;
  };

  if (utterance === "이전") {
    // Clear image-related context while keeping other clean values
    const sharedContextName = process.env.KAKAO_REPAIR_CONTEXT_NAME || "request";
    const sharedContextLifeSpan = process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN
      ? Number(process.env.KAKAO_REPAIR_CONTEXT_LIFESPAN)
      : 10;

    clearSessionImages(userId);

    const existingParams = getContextParams(payload, sharedContextName);
    const cleanRemaining = {};
    for (const key of Object.keys(existingParams || {})) {
      if (key === "imageUrl" || key === "image" || key === "imageUrls") continue;
      const cleanValue = extractFromContexts(payload, key);
      if (cleanValue) {
        cleanRemaining[key] = cleanValue;
      }
    }

    const clearedContext = buildContextControl(
      sharedContextName,
      cleanRemaining,
      sharedContextLifeSpan
    );
    const responseQuickReplies = buildQuickReplies();
    const response = buildQuickRepliesOnlyResponse(responseQuickReplies);
    appendContextControl(response, clearedContext);
    return res.status(200).json(response);
  }

  let sessionImagesList = getSessionImages(userId);
  const candidateImages = collectImageUrlsFromPayload(payload);
  const hasNewImages = candidateImages.length > 0;
  if (hasNewImages) {
    sessionImagesList = await addSessionImages(userId, candidateImages);
    const responseQuickReplies = buildQuickReplies();
    const carouselMessage = `사진 ${sessionImagesList.length}장이 추가되었습니다.`;
    const response = buildCarouselResponse(carouselMessage, sessionImagesList, responseQuickReplies);
    const contextPayload = {
      imageUrls: stringifyImageList(sessionImagesList),
      imageUrl: getLastImage(sessionImagesList)
    };
    appendSharedContext(payload, response, contextPayload);
    return res.status(200).json(response);
  }
  const hasImages = sessionImagesList.length > 0;
  const lastImage = getLastImage(sessionImagesList);
  const lastAction = (utterance || "").trim();

  if (lastAction === "다시입력") {
    clearSessionImages(userId);
    const responseQuickReplies = buildQuickReplies();
    const response = buildQuickRepliesOnlyResponse(responseQuickReplies);
    appendSharedContext(payload, response);
    return res.status(200).json(response);
  }

  if (lastAction === "사진 추가") {
    const responseQuickReplies = buildQuickReplies();
    const response = buildQuickRepliesOnlyResponse(responseQuickReplies);

    if (hasImages) {
      const contextPayload = {
        imageUrls: stringifyImageList(sessionImagesList),
        imageUrl: lastImage
      };
      appendSharedContext(payload, response, contextPayload);
    } else {
      appendSharedContext(payload, response);
    }

    return res.status(200).json(response);
  }

  if (lastAction === "다음") {
    const responseQuickReplies = buildQuickReplies();

    if (!hasImages) {
      const response = buildQuickRepliesOnlyResponse(responseQuickReplies);
      appendSharedContext(payload, response);
      return res.status(200).json(response);
    }

    clearSessionImages(userId);
    const response = buildQuickRepliesOnlyResponse(responseQuickReplies);
    appendSharedContext(payload, response, {
      imageUrls: stringifyImageList(sessionImagesList),
      imageUrl: lastImage
    });
    return res.status(200).json(response);
  }

  const responseQuickReplies = buildQuickReplies();

  if (hasImages) {
    const response = buildCarouselResponse(
      `사진 ${sessionImagesList.length}장이 저장되어 있습니다. 추가로 첨부하시거나 '다음'을 눌러 주세요.`,
      sessionImagesList,
      responseQuickReplies
    );
    const contextPayload = {
      imageUrls: stringifyImageList(sessionImagesList),
      imageUrl: lastImage
    };
    appendSharedContext(payload, response, contextPayload);
    return res.status(200).json(response);
  }

  const response = buildTextResponse("사진을 한 장씩 첨부해 주세요.", responseQuickReplies);
  appendSharedContext(payload, response);
  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "최종 정비 요청" (요청 생성/확인)
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/request
 * - Use 스킬데이터 사용 (Skill Data) for this block
 * - This skill reads context and displays summary
 * - Buttons: "요청 접수" (goes to submit block), "이전"
 */
app.post("/kakao/request", (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  // Extract urgency: context 우선, clientExtra는 fallback
  const clientExtra = payload?.action?.clientExtra || {};
  const urgencyFromExtra = clientExtra.urgency || "";

  const line = extractFromContexts(payload, "line") || "";
  const lineLabel = extractFromContexts(payload, "lineLabel") || (line ? `${line}라인` : "(미입력)");
  const facility = extractFromContexts(payload, "facility", "equipment", "설비") || "(미입력)";
  const symptom = extractFromContexts(payload, "symptom", "증상") || "(미입력)";
  const imageValue = extractFromContexts(payload, "imageUrls", "imageUrl") || "";
  const imageList = parseImageList(imageValue);
  const lastImage = getLastImage(imageList);
  const urgency = extractFromContexts(payload, "urgency", "긴급도") || urgencyFromExtra || "(미입력)";

  // Build summary text
  const photoLine = imageList.length > 0 ? `사진: ${imageList.length}장 첨부됨` : "사진: 없음";
  const summaryText = `<최종 요청>
공정명: ${lineLabel}
설비명: ${facility}
증상: ${symptom}
긴급도: ${urgency}
${photoLine}`;

  // Add buttons: "다음" (goes to submit block) and "이전"
  const blockIds = getBlockIds();
  const buttons = [];

  if (blockIds.SUBMIT) {
    buttons.push(createBlockButton("다음", blockIds.SUBMIT, "다음"));
  }
  buttons.push(createMessageButton("이전", "이전"));

  const response = imageList.length > 0
    ? buildImageTextResponse(
        {
          imageUrls: imageList,
          altText: "첨부 사진",
          text: summaryText
        },
        buttons
      )
    : buildTextResponse(summaryText, buttons);

  // Clean and save all values to context
  const cleanData = {};
  if (line) cleanData.line = line;
  if (lineLabel && lineLabel !== "(미입력)") cleanData.lineLabel = lineLabel;
  if (facility && facility !== "(미입력)") cleanData.facility = facility;
  if (symptom && symptom !== "(미입력)") cleanData.symptom = symptom;
  if (urgency && urgency !== "(미입력)") cleanData.urgency = urgency;
  if (imageList.length > 0) {
    cleanData.imageUrls = stringifyImageList(imageList);
    if (lastImage) cleanData.imageUrl = lastImage;
  }

  appendSharedContext(payload, response, cleanData);

  return res.status(200).json(response);
});

/**
 * Kakao iOpenBuilder skill endpoint for block: "접수 완료"
 *
 * In Kakao Chatbot Admin Center:
 * - Create a Skill, set URL to: {BASE_URL}/kakao/submit
 * - Use 스킬데이터 사용 (Skill Data) for this block
 * - This skill generates receipt number and displays confirmation
 * - Reads all data from "request" context
 */
app.post("/kakao/submit", async (req, res) => {
  const payload = req.body;
  updateBlockIdsFromPayload(payload);

  try {
    // Read all data from context and generate submission
    const submission = buildSubmissionData(payload);

    // Extract user information from payload
    const userId = payload?.userRequest?.user?.id || "unknown";
    const userProperties = payload?.userRequest?.user?.properties || {};
    const userName = userProperties.plusfriendUserKey || userId.substring(0, 10);

    console.log("정비 요청 접수됨:", submission);

    const originalImageList = Array.isArray(submission.imageUrls)
      ? submission.imageUrls
      : parseImageList(submission.imageUrl || "");

    const mirroredImages = await mirrorImageUrls(originalImageList);
    const storedImageUrls = mirroredImages.length > 0 ? mirroredImages : originalImageList;

    const lastStoredImage = getLastImage(storedImageUrls);
    submission.imageUrls = storedImageUrls;
    submission.imageUrl = lastStoredImage;

    // Save to database
    const db = require("./db");
    const savedRequest = await db.createRequest({
      receiptNumber: submission.receiptNumber,
      userId: userId,
      userName: userName,
      line: submission.line,
      lineLabel: submission.lineLabel,
      facility: submission.facility,
      symptom: submission.symptom,
      urgency: submission.urgency,
      imageUrl: lastStoredImage,
      imageUrls: storedImageUrls
    });

    console.log("✓ DB 저장 완료:", savedRequest.id);

    // Build confirmation message with receipt number
    const confirmationMessage = buildSubmissionConfirmation(submission);
    const response = buildTextResponse(confirmationMessage);

    // Store submission in context for tracking
    appendSharedContext(payload, response, { submission });

    return res.status(200).json(response);
  } catch (error) {
    console.error("✗ DB 저장 실패:", error);

    // 에러가 발생해도 사용자에게는 정상 응답 (내부 로깅만)
    const submission = buildSubmissionData(payload);
    const confirmationMessage = buildSubmissionConfirmation(submission);
    const response = buildTextResponse(confirmationMessage);

    return res.status(200).json(response);
  }
});

// ============================================
// Admin Dashboard API Endpoints
// ============================================

/**
 * GET /api/requests - List all requests with filtering
 * Query params:
 * - status: Filter by status (신규/대기/작업중/완료/지연)
 * - lineCode: Filter by line code (A/B/C)
 * - startDate: Filter by start date (ISO string)
 * - endDate: Filter by end date (ISO string)
 * - limit: Limit number of results
 */
app.get("/api/requests", async (req, res) => {
  try {
    const db = require("./db");
    const filters = {};

    if (req.query.status) filters.status = req.query.status;
    if (req.query.lineCode) filters.lineCode = req.query.lineCode;
    if (req.query.startDate) filters.startDate = req.query.startDate;
    if (req.query.endDate) filters.endDate = req.query.endDate;
    if (req.query.limit) filters.limit = parseInt(req.query.limit, 10);

    const requests = await db.getRequests(filters);
    const normalizedRequests = requests.map(normalizeRequestRow);

    return res.status(200).json({
      ok: true,
      count: normalizedRequests.length,
      requests: normalizedRequests
    });
  } catch (error) {
    console.error("✗ 요청 목록 조회 실패:", error);
    return res.status(500).json({
      ok: false,
      error: "Failed to fetch requests"
    });
  }
});

/**
 * GET /api/requests/:id - Get single request details
 */
app.get("/api/requests/:id", async (req, res) => {
  try {
    const db = require("./db");
    const id = parseInt(req.params.id, 10);

    if (isNaN(id)) {
      return res.status(400).json({
        ok: false,
        error: "Invalid request ID"
      });
    }

    const request = await db.getRequestById(id);
    const normalized = normalizeRequestRow(request);

    if (!normalized) {
      return res.status(404).json({
        ok: false,
        error: "Request not found"
      });
    }

    return res.status(200).json({
      ok: true,
      request: normalized
    });
  } catch (error) {
    console.error("✗ 요청 상세 조회 실패:", error);
    return res.status(500).json({
      ok: false,
      error: "Failed to fetch request"
    });
  }
});

/**
 * PATCH /api/requests/:id/status - Update request status
 * Body:
 * - status: New status (신규/대기/작업중/완료/지연)
 * - actor: Name of person making the change (optional, defaults to "상담원")
 * - comment: Comment about the change (optional)
 */
app.patch("/api/requests/:id/status", async (req, res) => {
  try {
    const db = require("./db");
    const id = parseInt(req.params.id, 10);
    const { status, actor, comment } = req.body;

    if (isNaN(id)) {
      return res.status(400).json({
        ok: false,
        error: "Invalid request ID"
      });
    }

    if (!status) {
      return res.status(400).json({
        ok: false,
        error: "Status is required"
      });
    }

    const validStatuses = ["신규", "대기", "작업중", "완료", "지연"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid status. Must be one of: ${validStatuses.join(", ")}`
      });
    }

    const updatedRequest = await db.updateRequestStatus(
      id,
      status,
      actor || "상담원",
      comment || null
    );
    const normalized = normalizeRequestRow(updatedRequest);

    return res.status(200).json({
      ok: true,
      request: normalized
    });
  } catch (error) {
    console.error("✗ 상태 업데이트 실패:", error);
    return res.status(500).json({
      ok: false,
      error: error.message || "Failed to update status"
    });
  }
});

/**
 * GET /api/requests/:id/history - Get history for a request
 */
app.get("/api/requests/:id/history", async (req, res) => {
  try {
    const db = require("./db");
    const id = parseInt(req.params.id, 10);

    if (isNaN(id)) {
      return res.status(400).json({
        ok: false,
        error: "Invalid request ID"
      });
    }

    const history = await db.getHistoryByRequestId(id);

    return res.status(200).json({
      ok: true,
      count: history.length,
      history
    });
  } catch (error) {
    console.error("✗ 이력 조회 실패:", error);
    return res.status(500).json({
      ok: false,
      error: "Failed to fetch history"
    });
  }
});

/**
 * GET /api/stats - Get dashboard statistics
 * Query params:
 * - startDate: Filter by start date (ISO string)
 * - endDate: Filter by end date (ISO string)
 */
app.get("/api/stats", async (req, res) => {
  try {
    const db = require("./db");
    const filters = {};

    if (req.query.startDate) filters.startDate = req.query.startDate;
    if (req.query.endDate) filters.endDate = req.query.endDate;

    const stats = await db.getStats(filters);

    // Calculate total and completion percentage
    const total = Object.values(stats).reduce((sum, count) => sum + count, 0);
    const completionRate = total > 0 ? ((stats["완료"] / total) * 100).toFixed(1) : 0;

    return res.status(200).json({
      ok: true,
      stats: {
        ...stats,
        total,
        completionRate: parseFloat(completionRate)
      }
    });
  } catch (error) {
    console.error("✗ 통계 조회 실패:", error);
    return res.status(500).json({
      ok: false,
      error: "Failed to fetch statistics"
    });
  }
});

const port = process.env.PORT ? Number(process.env.PORT) : 3000;
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Kakao skill server listening on port ${port}`);
});
