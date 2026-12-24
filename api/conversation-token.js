/**
 * Vercel Serverless Function: GET /api/conversation-token
 *
 * Securely exchanges the server-side ELEVENLABS_API_KEY for a short-lived
 * WebRTC conversation token so the API key is never exposed to the browser.
 *
 * Required server env vars:
 *   ELEVENLABS_API_KEY
 *   ELEVENLABS_AGENT_ID
 */

const TOKEN_ENDPOINT_BASE = "https://api.elevenlabs.io/v1/convai/conversation/token";
const UPSTREAM_TIMEOUT_MS = 10000;

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, {
      error: "Method not allowed. Use GET.",
      code: "METHOD_NOT_ALLOWED"
    });
  }

  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  const agentId = (process.env.ELEVENLABS_AGENT_ID || "").trim();

  if (!apiKey) {
    return sendJson(res, 503, {
      error: "Exploro's voice isn't set up on the server yet.",
      code: "MISSING_API_KEY"
    });
  }

  if (!agentId) {
    return sendJson(res, 503, {
      error: "Exploro's voice agent isn't configured on the server yet.",
      code: "MISSING_AGENT_ID"
    });
  }

  if (!/^agent_[a-zA-Z0-9]+$/.test(agentId)) {
    return sendJson(res, 500, {
      error: "The voice agent configuration is invalid.",
      code: "INVALID_AGENT_ID"
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const url = `${TOKEN_ENDPOINT_BASE}?agent_id=${encodeURIComponent(agentId)}`;
    const upstream = await fetch(url, {
      method: "GET",
      headers: {
        "xi-api-key": apiKey,
        Accept: "application/json"
      },
      signal: controller.signal
    });

    if (!upstream.ok) {
      let code = "TOKEN_UPSTREAM_ERROR";
      let status = 502;
      let message = "Couldn't start voice chat right now. Please try again!";

      if (upstream.status === 401 || upstream.status === 403) {
        code = "AUTH_ERROR";
        status = 502;
        message = "Exploro couldn't sign in to the voice service right now.";
      } else if (upstream.status === 404) {
        code = "AGENT_NOT_FOUND";
        status = 502;
        message = "Exploro's voice agent couldn't be found.";
      } else if (upstream.status === 429) {
        code = "RATE_LIMITED";
        status = 429;
        message = "Exploro is a bit busy right now! Please wait a moment and try again.";
      }

      // Log only safe metadata (never API keys or raw auth headers)
      console.error(`[conversation-token] Upstream error status=${upstream.status} code=${code}`);
      return sendJson(res, status, { error: message, code });
    }

    const data = await upstream.json();
    if (!data || typeof data.token !== "string" || !data.token.trim()) {
      console.error("[conversation-token] Upstream response missing token field");
      return sendJson(res, 502, {
        error: "Received an unexpected response from the voice service.",
        code: "INVALID_TOKEN_RESPONSE"
      });
    }

    return sendJson(res, 200, { token: data.token });
  } catch (err) {
    const isTimeout = err && (err.name === "AbortError" || err.name === "TimeoutError");
    console.error(`[conversation-token] Request failed (${isTimeout ? "timeout" : "network"})`);
    return sendJson(res, isTimeout ? 504 : 502, {
      error: isTimeout
        ? "Taking too long to connect to Exploro. Please try again!"
        : "Couldn't reach the voice service. Check your internet connection!",
      code: isTimeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_NETWORK_ERROR"
    });
  } finally {
    clearTimeout(timeout);
  }
};
