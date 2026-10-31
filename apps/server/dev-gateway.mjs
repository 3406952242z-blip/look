// Look dev gateway — single port (:8080) in front of the two dev servers.
//   /api/*  (HTTP + WebSocket upgrade) -> 127.0.0.1:3001  (fastify api)
//   everything else (HTTP + HMR ws)    -> 127.0.0.1:3000  (next web)
// Lets a phone / another computer reach the whole app through ONE address
// (LAN IP or tunnel) without the frontend hard-coding localhost:3001.
import http from "node:http";
import net from "node:net";

const WEB = { host: "127.0.0.1", port: 3000 };
const API = {
  host: "127.0.0.1",
  port: Number(process.env.LOOMIC_SERVER_PORT || 3001),
};
const LISTEN_PORT = 8080;

const pick = (url) => ((url || "/").startsWith("/api/") ? API : WEB);

// Rewrite Origin/Referer to the whitelisted local origin. The web app is
// same-origin, so it never needs real CORS headers; this lets any external
// origin (tunnel domain, LAN IP) reach the API without hitting the server's
// Origin allowlist (quick-tunnel URLs change every restart, so allowlisting
// them is not viable).
function normalizeOrigin(headers) {
  const h = { ...headers };
  if (h.origin) h.origin = "http://localhost:3000";
  if (h.referer) {
    h.referer = String(h.referer).replace(
      /https?:\/\/[^/]+/,
      "http://localhost:3000",
    );
  }
  return h;
}

const server = http.createServer((req, res) => {
  const t = pick(req.url);
  const upstream = http.request(
    {
      host: t.host,
      port: t.port,
      path: req.url,
      method: req.method,
      headers: normalizeOrigin(req.headers),
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain" });
    }
    res.end("upstream unavailable");
  });
  req.pipe(upstream);
});

server.on("upgrade", (req, socket, head) => {
  const t = pick(req.url);
  const upstream = net.connect(t.port, t.host, () => {
    let headerBlock = `${req.method} ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      let name = req.rawHeaders[i];
      let value = req.rawHeaders[i + 1];
      const lower = name.toLowerCase();
      if (lower === "origin") value = "http://localhost:3000";
      if (lower === "referer") {
        value = String(value).replace(
          /https?:\/\/[^/]+/,
          "http://localhost:3000",
        );
      }
      headerBlock += `${name}: ${value}\r\n`;
    }
    headerBlock += "\r\n";
    upstream.write(headerBlock);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(
      `[gateway] port ${LISTEN_PORT} already in use — assuming another gateway is running.`,
    );
    process.exit(0);
  }
  console.error("[gateway] fatal:", err);
  process.exit(1);
});

server.listen(LISTEN_PORT, "0.0.0.0", () => {
  console.log(
    `[gateway] http://0.0.0.0:${LISTEN_PORT} -> web:${WEB.port} + api:${API.port}`,
  );
});
