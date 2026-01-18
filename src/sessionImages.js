const { mirrorImageUrls } = require("./storage");
const { parseImageList } = require("./images");

const sessions = new Map();

function normalize(url) {
  return typeof url === "string" ? url.trim() : "";
}

async function addSessionImages(userId, rawUrls = []) {
  if (!userId) return [];

  const session = sessions.get(userId) || [];
  const existingOriginal = new Set(session.map((item) => item.originalUrl));
  const existingPublic = new Set(session.map((item) => item.publicUrl));

  const parsed = parseImageList(rawUrls);

  const remoteUrls = [];
  const newEntries = [];

  for (const candidate of parsed) {
    const url = normalize(candidate);
    if (!url) continue;
    if (existingOriginal.has(url) || existingPublic.has(url)) continue;

    if (/^https?:\/\//i.test(url)) {
      remoteUrls.push(url);
    } else {
      newEntries.push({ originalUrl: url, publicUrl: url });
    }
  }

  if (remoteUrls.length > 0) {
    const mirrored = await mirrorImageUrls(remoteUrls);
    for (let i = 0; i < remoteUrls.length; i++) {
      const originalUrl = remoteUrls[i];
      const publicUrl = normalize(mirrored[i]) || originalUrl;
      if (existingOriginal.has(originalUrl) || existingPublic.has(publicUrl)) continue;
      newEntries.push({ originalUrl, publicUrl });
    }
  }

  if (newEntries.length > 0) {
    sessions.set(userId, session.concat(newEntries));
  } else if (!sessions.has(userId)) {
    sessions.set(userId, session);
  }

  return getSessionImages(userId);
}

function getSessionImages(userId) {
  if (!userId) return [];
  const session = sessions.get(userId) || [];
  return session.map((item) => item.publicUrl);
}

function clearSessionImages(userId) {
  if (!userId) return;
  sessions.delete(userId);
}

module.exports = {
  addSessionImages,
  getSessionImages,
  clearSessionImages
};
