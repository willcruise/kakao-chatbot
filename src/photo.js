/**
 * Kakao iOpenBuilder media (photo) parsing helpers.
 *
 * For image messages, payload commonly includes:
 * payload.userRequest.params.media = { type: "image", url: "https://..." }
 */

function normalizeMediaEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const type = typeof entry.type === "string" ? entry.type : "";
  const url = typeof entry.url === "string" ? entry.url : "";
  if (!type || !url) return null;
  return { type, url };
}

function extractMediaList(payload) {
  const media = payload?.userRequest?.params?.media;
  if (!media) return [];

  const items = Array.isArray(media) ? media : [media];
  const normalized = [];

  for (const entry of items) {
    const mediaEntry = normalizeMediaEntry(entry);
    if (mediaEntry) {
      normalized.push(mediaEntry);
    }
  }

  return normalized;
}

function extractMedia(payload) {
  const mediaList = extractMediaList(payload);
  if (mediaList.length === 0) return null;
  return mediaList[mediaList.length - 1];
}

function extractImageUrl(payload) {
  const media = extractMedia(payload);
  if (!media) return "";
  if (String(media.type).toLowerCase() !== "image") return "";
  return media.url;
}

function extractImageUrls(payload) {
  return extractMediaList(payload)
    .filter((media) => String(media.type).toLowerCase() === "image")
    .map((media) => media.url);
}

module.exports = {
  extractMedia,
  extractImageUrl,
  extractImageUrls
};
