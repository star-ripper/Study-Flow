/**
 * Validates dynamic href/src URLs so javascript:, data:, or vbscript: payloads
 * cannot be injected into anchor tags or image attributes.
 */
export function safeUrl(rawUrl, { allowRelative = true } = {}) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (allowRelative && trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
