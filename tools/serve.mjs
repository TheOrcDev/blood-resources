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

function byteRange(header, size) {
  if (!header || typeof header !== "string") return null;
  const m = header.match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return null;
  let start = m[1] === "" ? NaN : Number(m[1]);
  let end = m[2] === "" ? NaN : Number(m[2]);
  if (!Number.isInteger(start) && !Number.isInteger(end)) return null;
  if (!Number.isInteger(start)) {
    // "bytes=-10" asks for the last ten.
    start = Math.max(0, size - end);
    end = size - 1;
  }
  if (!Number.isInteger(end)) end = size - 1;
  if (start < 0 || end < start || start >= size) return null;
  if (end >= size) end = size - 1;
  return { start, end };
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
        const range = byteRange(req.headers.range, st.size);
        const headers = {
          "Content-Type": typeOf(realFile),
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
        };
        let start = 0;
        let end = st.size - 1;
        let status = 200;
        if (range) {
          start = range.start;
          end = range.end;
          status = 206;
          headers["Content-Range"] = "bytes " + start + "-" + end + "/" + st.size;
        }
        headers["Content-Length"] = end - start + 1;
        res.writeHead(status, headers);
        if (st.size === 0) {
          res.end();
          return;
        }
        const stream = fs.createReadStream(realFile, { start, end });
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
