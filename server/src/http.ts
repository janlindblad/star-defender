import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { STATUS_PAGE } from "./status-page";

export interface HttpOptions {
  port: number;
  /** Directory with the built client; served under /play/ when it exists. */
  clientDist: string;
  stats: () => { players: number; connections: number };
  /** Public base URL of this server as seen by players (e.g. behind a proxy). Overrides detection. */
  publicUrl?: string;
  /** Port of the Vite dev server, used for invites when there is no built client. */
  devClientPort?: number;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

const startedAt = Date.now();
const SAFE_HOST = /^[A-Za-z0-9.\-]+(:\d+)?$|^\[[0-9a-fA-F:]+\](:\d+)?$/;

function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((i) => i.family === "IPv4" && !i.internal)
    .map((i) => i.address);
}

export function inviteUrls(opts: HttpOptions, hostHeader: string | undefined): string[] {
  const hasClient = fs.existsSync(path.join(opts.clientDist, "index.html"));
  const build = (base: string, host: string): string => {
    if (hasClient) return `${base}/play/`;
    return `http://${host}:${opts.devClientPort ?? 5173}/?server=${encodeURIComponent(`${host}:${opts.port}`)}`;
  };
  if (opts.publicUrl) {
    const base = opts.publicUrl.replace(/\/+$/, "");
    return [build(base, new URL(base).hostname)];
  }
  const hosts: string[] = [];
  if (hostHeader && SAFE_HOST.test(hostHeader)) {
    const name = hostHeader.replace(/:\d+$/, "");
    if (name !== "localhost" && !name.startsWith("127.") && name !== "[::1]") hosts.push(name);
  }
  for (const a of lanAddresses()) if (!hosts.includes(a)) hosts.push(a);
  if (hosts.length === 0) hosts.push("localhost");
  return hosts.map((h) => build(`http://${h}:${opts.port}`, h));
}

function serveClient(opts: HttpOptions, pathname: string, res: http.ServerResponse): void {
  const root = path.resolve(opts.clientDist);
  let rel: string;
  try {
    rel = decodeURIComponent(pathname.slice("/play/".length)) || "index.html";
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    const hint = fs.existsSync(root) ? "Not found" : "Client not built. Run `npm run build`.";
    res.writeHead(404, { "Content-Type": "text/plain" }).end(hint);
    return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

export function createRequestListener(opts: HttpOptions): http.RequestListener {
  return (req, res) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
    } else if (pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(STATUS_PAGE);
    } else if (pathname === "/api/status") {
      const body = JSON.stringify({
        ...opts.stats(),
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        invites: inviteUrls(opts, req.headers.host),
      });
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(body);
    } else if (pathname === "/play") {
      res.writeHead(301, { Location: "/play/" }).end();
    } else if (pathname.startsWith("/play/")) {
      serveClient(opts, pathname, res);
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  };
}
