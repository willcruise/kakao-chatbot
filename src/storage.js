const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const UPLOADS_DIR = path.join(__dirname, "..", "uploads");
const DEFAULT_TIMEOUT_MS = 10000;
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || process.env.BASE_URL || "").trim();

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  return UPLOADS_DIR;
}

function isRemoteUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function toPublicUrl(pathname) {
  if (!pathname) return "";
  if (isRemoteUrl(pathname)) return pathname;
  if (PUBLIC_BASE_URL) {
    try {
      const base = PUBLIC_BASE_URL.endsWith("/") ? PUBLIC_BASE_URL : `${PUBLIC_BASE_URL}/`;
      return new URL(pathname.replace(/^\//, ""), base).toString();
    } catch {
      // fall through
    }
  }
  return pathname;
}

async function fetchWithTimeout(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (typeof fetch !== "function") {
    throw new Error("fetch is not available in this Node.js runtime");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

function determineFileExtension(url) {
  try {
    const parsed = new URL(url);
    const ext = path.extname(parsed.pathname);
    if (ext && ext.length <= 5) {
      return ext;
    }
  } catch {
    // Ignore parsing errors, fall back to default.
  }
  return ".jpg";
}

async function downloadImageToUploads(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string") {
    throw new Error("Invalid image URL");
  }

  ensureUploadsDir();

  const response = await fetchWithTimeout(imageUrl);
  if (!response.ok) {
    throw new Error(`Failed to download image: HTTP ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const ext = determineFileExtension(imageUrl);
  const filename = `${Date.now()}-${randomUUID()}${ext}`;
  const filePath = path.join(UPLOADS_DIR, filename);

  fs.writeFileSync(filePath, buffer);

  const relativePath = `/uploads/${filename}`;
  return {
    filePath,
    publicUrl: toPublicUrl(relativePath),
    relativeUrl: relativePath
  };
}

async function mirrorImageUrls(imageUrls = []) {
  if (!Array.isArray(imageUrls) || imageUrls.length === 0) return [];

  ensureUploadsDir();

  const tasks = imageUrls.map(async (url) => {
    if (typeof url !== "string" || !url.trim()) return null;
    const trimmed = url.trim();

    if (!isRemoteUrl(trimmed)) {
      return toPublicUrl(trimmed);
    }

    try {
      const { publicUrl } = await downloadImageToUploads(trimmed);
      return publicUrl;
    } catch (error) {
      console.error("✗ 이미지 다운로드 실패:", error);
      return trimmed;
    }
  });

  const results = await Promise.allSettled(tasks);
  return results
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter(Boolean);
}

module.exports = {
  downloadImageToUploads,
  ensureUploadsDir,
  mirrorImageUrls
};
