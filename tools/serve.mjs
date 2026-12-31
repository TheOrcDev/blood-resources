#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

function typeOf(file) {
  return TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function hasDotPart(relPath) {
  return relPath.split("/").some((part) => part.startsWith("."));
}

export function createServer(dir) {
  const root = path.resolve(dir);
  const realRoot = fs.realpathSync(root);
  return http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad path\n");
      return;
    }
    if (rel.includes("\0") || rel.includes("\\")) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad path\n");
      return;
    }
    if (rel === "/") rel = "/index.html";
    if (hasDotPart(rel)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found\n");
      return;
    }
    const file = path.normalize(path.join(root, rel));
    if (!inside(root, file)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found\n");
      return;
    }
    fs.lstat(file, (err, st) => {
      if (err || st.isSymbolicLink() || !st.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found\n");
        return;
      }
      fs.realpath(file, (realErr, realFile) => {
        if (realErr || !inside(realRoot, realFile)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found\n");
          return;
        }
        res.writeHead(200, {
          "Content-Type": typeOf(realFile),
          "Content-Length": st.size,
          "Cache-Control": "no-store",
        });
        const stream = fs.createReadStream(realFile);
        stream.on("error", () => {
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          }
          res.end();
        });
        stream.pipe(res);
      });
    });
  });
}

export function listen(dir, opts = {}) {
  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    fail("Can't serve " + root + ": no such folder. Run node tools/page.mjs --index samples/index.json --out out/ first.");
  }
  const host = opts.host || "127.0.0.1";
  const port = opts.port ?? 4173;
  const server = createServer(root);
  return new Promise((resolve, reject) => {
    server.on("error", (err) => {
      if (err.code === "EADDRINUSE") {
        fail(
          "Port " +
            port +
            " is already in use. Stop the other program, or pick another port with --port NUMBER."
        );
      }
      reject(err);
    });
    server.listen(port, host, () => {
      const addr = server.address();
      const shown = "http://" + host + ":" + addr.port + "/";
      console.log(shown);
      resolve(server);
    });
  });
}

function parseArgs(argv) {
  const got = { dir: null, port: 4173 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port") {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 65535) {
        fail("Need a port number after --port, from 0 to 65535.");
      }
      got.port = n;
    } else if (a.startsWith("-")) {
      fail("Unknown flag " + a + ". Use: node tools/serve.mjs out/");
    } else if (got.dir) {
      fail("Give one folder to serve, not " + got.dir + " and " + a + ".");
    } else {
      got.dir = a;
    }
  }
  return got;
}

async function main() {
  const got = parseArgs(process.argv.slice(2));
  if (!got.dir) {
    fail("Need a folder to serve. Example: node tools/serve.mjs out/");
  }
  await listen(got.dir, { port: got.port });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
