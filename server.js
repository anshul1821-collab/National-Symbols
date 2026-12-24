/**
 * Minimal local development server for Symbols of the World.
 * Serves the static game AND routes GET /api/conversation-token to the
 * Vercel serverless handler so local voice testing matches production.
 *
 * Usage:
 *   node server.js
 *   (reads ELEVENLABS_API_KEY and optional ELEVENLABS_AGENT_ID from .env.local or .env)
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const tokenHandler = require("./api/conversation-token");

const ROOT_DIR = __dirname;
const PORT = Number(process.env.PORT) || 8000;
const HOST = process.env.HOST || "127.0.0.1";

function loadEnvFile(filename) {
  const fullPath = path.join(ROOT_DIR, filename);
  if (!fs.existsSync(fullPath)) return;
  const content = fs.readFileSync(fullPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".glb": "model/gltf-binary",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

const BLOCKED_SEGMENTS = new Set([
  ".git",
  ".vercel",
  "node_modules",
  "api",
  "server.js",
  "package.json",
  "package-lock.json",
  "vercel.json"
]);

function isBlockedPath(relPath) {
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return false;
  for (const part of parts) {
    if (part.toLowerCase().startsWith(".env")) return true;
  }
  return BLOCKED_SEGMENTS.has(parts[0].toLowerCase());
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  let pathname = "/";
  try {
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch (_err) {
    res.statusCode = 400;
    res.end("Bad Request");
    return;
  }

  if (pathname === "/api/conversation-token") {
    try {
      await tokenHandler(req, res);
    } catch (err) {
      console.error("[dev-server] Handler error:", err && err.message ? err.message : err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Internal server error", code: "INTERNAL_ERROR" }));
      }
    }
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  const normalizedRel = path
    .normalize(pathname === "/" ? "/index.html" : pathname)
    .replace(/^(\.\.[/\\])+/, "")
    .replace(/^[/\\]+/, "");

  if (isBlockedPath(normalizedRel)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  let filePath = path.resolve(ROOT_DIR, normalizedRel);
  if (!filePath.startsWith(ROOT_DIR + path.sep) && filePath !== path.join(ROOT_DIR, "index.html")) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.statusCode = 404;
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
    res.setHeader("Permissions-Policy", "microphone=(self)");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on("error", () => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end("Internal Server Error");
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  const keyConfigured = Boolean((process.env.ELEVENLABS_API_KEY || "").trim());
  const agentConfigured = Boolean((process.env.ELEVENLABS_AGENT_ID || "").trim());
  console.log(`Symbols of the World dev server running at http://${HOST}:${PORT}`);
  console.log(
    `Voice token endpoint: http://${HOST}:${PORT}/api/conversation-token ` +
      `(ELEVENLABS_API_KEY: ${keyConfigured ? "configured" : "NOT SET"}, ` +
      `ELEVENLABS_AGENT_ID: ${agentConfigured ? "configured" : "NOT SET"})`
  );
});
