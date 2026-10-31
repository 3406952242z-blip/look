/**
 * A UUID that also works over plain http.
 *
 * crypto.randomUUID() exists only in a secure context. The app is routinely opened
 * as http://<lan-ip>:8080 from a phone or another machine, where the whole Web
 * Crypto surface is gone — and a caller that assumes randomUUID() is there throws
 * during render, unmounting the tree and leaving the server-rendered loading
 * screen behind. That looks exactly like "the app never loads", with a healthy API
 * and a valid session.
 *
 * getRandomValues() falls back to Math.random() only when even that is missing;
 * these ids label toasts, uploads and canvas items, they are not secrets.
 */
export function randomId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (typeof c?.randomUUID === "function") return c.randomUUID();

  const bytes = new Uint8Array(16);
  if (typeof c?.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1)
      bytes[i] = Math.floor(Math.random() * 256);
  }
  // RFC 4122 version 4 layout
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
