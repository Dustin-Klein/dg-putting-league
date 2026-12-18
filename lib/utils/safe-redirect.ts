const origin = "https://redirect.invalid";

export function safeInternalPath(value: string | null, fallback = "/"): string {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\s\p{Cc}]/u.test(value)) {
    return fallback;
  }

  const url = new URL(value, origin);
  // Dot segments can turn a local path into a network-path reference.
  if (url.origin !== origin || /^\/(?:\/|%2f)/i.test(url.pathname) ||
      /%(?:5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(url.pathname)) {
    return fallback;
  }

  return url.pathname + url.search + url.hash;
}
