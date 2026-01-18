/**
 * Submit module - handles final repair request submission
 */

const { extractFromContexts } = require("./request");
const { parseImageList, getLastImage } = require("./images");

/**
 * Generate receipt number in format: REQ-MMDDHHMM-XXX
 * - MM: Month (2 digits)
 * - DD: Day (2 digits)
 * - HH: Hour (2 digits)
 * - MM: Minute (2 digits)
 * - XXX: 3-digit random number (000-999) to prevent collisions
 *
 * Example: REQ-01172201-752 (16 characters)
 */
function generateReceiptNumber() {
  const now = new Date();

  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hour = String(now.getHours()).padStart(2, '0');
  const minute = String(now.getMinutes()).padStart(2, '0');

  // Generate 3-digit random number (000-999)
  const random = String(Math.floor(Math.random() * 1000)).padStart(3, '0');

  return `REQ-${month}${day}${hour}${minute}-${random}`;
}

/**
 * Format submission time in format: YYYY-MM-DD HH:mm
 */
function formatSubmissionTime(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');

  return `${year}-${month}-${day} ${hour}:${minute}`;
}

/**
 * Build submission data from context
 */
function buildSubmissionData(payload) {
  const lineCode = extractFromContexts(payload, "line");
  const lineLabel = extractFromContexts(payload, "lineLabel");
  const facility = extractFromContexts(payload, "facility", "equipment", "설비", "설비명");
  const symptom = extractFromContexts(payload, "symptom", "증상");
  const urgency = extractFromContexts(payload, "urgency", "priority", "긴급도", "우선순위");
  const imageValue = extractFromContexts(payload, "imageUrls", "imageUrl", "photoUrl", "image", "photo");
  const imageUrls = parseImageList(imageValue);
  const imageUrl = getLastImage(imageUrls);

  const now = new Date();
  const receiptNumber = generateReceiptNumber();
  const submissionTime = formatSubmissionTime(now);

  return {
    receiptNumber,
    submissionTime,
    line: lineCode,
    lineLabel,
    facility,
    symptom,
    urgency,
    imageUrl,
    imageUrls,
    submittedAt: now.toISOString()
  };
}

/**
 * Build submission confirmation message
 */
function buildSubmissionConfirmation(submission) {
  const parts = [
    "접수완료",
    `접수번호: ${submission.receiptNumber}`,
    `접수시간: ${submission.submissionTime}`,
    "담당자가 확인 중입니다. 진행상황은 실시간으로 공유됩니다."
  ];
  return parts.join("\n");
}

module.exports = {
  generateReceiptNumber,
  formatSubmissionTime,
  buildSubmissionData,
  buildSubmissionConfirmation
};
