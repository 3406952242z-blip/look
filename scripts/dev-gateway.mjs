/**
 * Single-port dev gateway for LAN / tunnel access.
 *
 * Why this exists: the web app talks to the API same-origin (NEXT_PUBLIC_SERVER_BASE_URL
 * is empty), which is the only mode that works from a phone — a hardcoded
 * http://localhost:3001 pointed every device at itself. Same-origin means one host,
 * so web and API have to share a port. This proxies 0.0.0.0:8080:
 *
 *   /api/*  -> http://127.0.0.1:3002/api/*
 *   /*      -> http://127.0.0.1:3000/*        (Next.js, including HMR websockets)
 *
 * Usage: node scripts/dev-gateway.mjs   (env: GATEWAY_PORT, WEB_PORT, API_PORT)
 */
import http from "node:http";
import net from "node:net";

const PORT = Number(process.env.GATEWAY_PORT ?? 8080);
const WEB = { host: "127.0.0.1", port: Number(process.env.WEB_PORT ?? 3000) };
// API_PORT is the gateway's own name for it; LOOMIC_SERVER_PORT is what the rest
// of the project uses. Accepting both keeps a changed port from silently
// pointing the gateway at nothing.
const API = {
  host: "127.0.0.1",
  port: Number(process.env.API_PORT ?? process.env.LOOMIC_SERVER_PORT ?? 3002),
};

function forward(req, res, target) {
  // Keep the address the browser used: the API needs it to recognise a same-origin
  // request coming through the gateway (otherwise every POST looks cross-origin).
  const headers = {
    ...req.headers,
    host: `${target.host}:${target.port}`,
    "x-forwarded-host": req.headers.host ?? "",
    "x-forwarded-proto": "http",
  };
  const proxy = http.request(
    {
      host: target.host,
      port: target.port,
      method: req.method,
      path: req.url,
      headers,
    },
    (upstream) => {
      res.writeHead(upstream.statusCode ?? 502, upstream.headers);
      upstream.pipe(res);
    },
  );
  proxy.on("error", (err) => {
    if (res.headersSent) return;
    res.writeHead(502, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: "upstream_unreachable",
        target: `${target.host}:${target.port}`,
        detail: err.message,
      }),
    );
  });
  req.pipe(proxy);
}

const server = http.createServer((req, res) => {
  const url = req.url ?? "/";
  const isApi = url.startsWith("/api/") || url === "/api";
  forward(req, res, isApi ? API : WEB);
});

// Next.js dev client and any websocket route need the raw socket upgrade.
server.on("upgrade", (req, socket, head) => {
  const isApi = (req.url ?? "").startsWith("/api/");
  const target = isApi ? API : WEB;
  const upstream = net.connect(target.port, target.host, () => {
    const headerLines = Object.entries(req.headers)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
      .join("\r\n");
    upstream.write(
      `${req.method} ${req.url} HTTP/1.1\r\n${headerLines}\r\n\r\n`,
    );
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[gateway] http://0.0.0.0:${PORT}  api -> ${API.port}  web -> ${WEB.port}`,
  );
});
