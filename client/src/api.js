export async function apiRequest(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: "same-origin"
  });
  if (response.status === 204) {
    return null;
  }

  const text = await response.text();
  let body = null;
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      if (response.ok) {
        throw new Error(`The server returned an invalid response (${response.status}).`);
      }
    }
  } else if (response.ok) {
    throw new Error(`The server returned an empty response (${response.status}).`);
  }

  if (!response.ok) {
    if (response.status === 401 && !options.ignoreUnauthorizedEvent && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("studyflow:unauthorized", {
        detail: { message: body?.error || "Session expired. Please log in again." }
      }));
    }
    throw new Error(body?.error || `Request failed (${response.status}).`);
  }
  return body;
}
