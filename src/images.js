function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  return trimmed;
}

function parseImageList(value) {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value
      .map(normalizeUrl)
      .filter(Boolean);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parseImageList(parsed);
        }
      } catch (error) {
        // Fall through to treat as single string
      }
    }

    if (trimmed.includes("\n")) {
      return trimmed
        .split("\n")
        .map(normalizeUrl)
        .filter(Boolean);
    }

    if (trimmed.includes("|")) {
      return trimmed
        .split("|")
        .map(normalizeUrl)
        .filter(Boolean);
    }

    return [normalizeUrl(trimmed)];
  }

  if (typeof value === "object") {
    const candidates = [];
    for (const key of ["url", "value", "resolvedValue", "origin"]) {
      if (value[key]) {
        candidates.push(...parseImageList(value[key]));
      }
    }
    return candidates.filter(Boolean);
  }

  return [];
}

function mergeImageLists(existing = [], incoming = []) {
  const result = [];
  const seen = new Set();

  function addList(list) {
    for (const url of list || []) {
      const normalized = normalizeUrl(url);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(normalized);
    }
  }

  addList(existing);
  addList(incoming);

  return result;
}

function stringifyImageList(list = []) {
  const normalized = parseImageList(list);
  const deduped = [];
  const seen = new Set();
  for (const url of normalized) {
    if (seen.has(url)) continue;
    seen.add(url);
    deduped.push(url);
  }
  return JSON.stringify(deduped);
}

function getLastImage(list = []) {
  const normalized = parseImageList(list);
  if (normalized.length === 0) return "";
  return normalized[normalized.length - 1];
}

function collectImageUrlsFromPayload(payload) {
  const urls = [];
  const seen = new Set();

  const push = (value) => {
    for (const candidate of parseImageList(value)) {
      const normalized = normalizeUrl(candidate);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      urls.push(normalized);
    }
  };

  const userParams = payload?.userRequest?.params || {};
  push(userParams.image);
  push(userParams.images);
  push(userParams.photo);
  push(userParams.photoUrl);
  push(userParams.imageUrl);
  push(userParams.media);

  const actionParams = payload?.action?.params || {};
  push(actionParams.image);
  push(actionParams.images);
  push(actionParams.photo);
  push(actionParams.photoUrl);
  push(actionParams.imageUrl);

  const detailParams = payload?.action?.detailParams || {};
  Object.values(detailParams || {}).forEach((detail) => {
    push(detail);
  });

  const clientExtra = payload?.action?.clientExtra || {};
  push(clientExtra.image);
  push(clientExtra.images);
  push(clientExtra.photo);
  push(clientExtra.photoUrl);
  push(clientExtra.imageUrl);

  return urls;
}

module.exports = {
  parseImageList,
  mergeImageLists,
  stringifyImageList,
  getLastImage,
  collectImageUrlsFromPayload
};
