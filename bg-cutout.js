/* Background cut-out model (MediaPipe selfie segmentation): downloaded once, ONLY when the user
   presses "Get background cut-out" in the editor, never at start-up or in the background
   (Create Summat, 8 Dec 2026 - the same way its picture search works).

   One pinned file from the npm registry - @mediapipe/selfie_segmentation 0.1.1675465747
   (Apache-2.0), about 4 MB - checked against its published SHA-512 before anything is kept.
   Only the 9 files the cut-out runs on are unpacked, into <data>/models/bg-cutout/<version>/,
   and the editor then loads them from this PC (/models/bg-cutout/<file>). Nothing else is
   downloaded, and nothing about the user's footage is ever sent: the cut-out runs in the
   editor on this PC.

   Test hook: FABLECUT_TEST_BGCUT_URL + FABLECUT_TEST_BGCUT_SHA512 point the download at a
   local fixture, and only an http://127.0.0.1:<port>/ address is accepted for it. */
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const VERSION = "0.1.1675465747";
const URL_PINNED = `https://registry.npmjs.org/@mediapipe/selfie_segmentation/-/selfie_segmentation-${VERSION}.tgz`;
const SHA512_PINNED = "IxYxNhwE5VwOm52L1yoFWYLP7q9Pd+NJjzOC5tlepfvEGaY3o9hslhUrx9BgseqdfZtKSDtd/4NfCSMjNzQalA==";
const DOWNLOAD_BYTES = 4049373;      // the .tgz
const MAX_BYTES = 8 * 1024 * 1024;   // refuse anything much bigger than that
/* What the cut-out runs on (what selfie_segmentation.js asks locateFile for), and its size on disk. */
const FILES = [
  "selfie_segmentation.js", "selfie_segmentation.binarypb",
  "selfie_segmentation.tflite", "selfie_segmentation_landscape.tflite",
  "selfie_segmentation_solution_simd_wasm_bin.js", "selfie_segmentation_solution_simd_wasm_bin.wasm",
  "selfie_segmentation_solution_simd_wasm_bin.data",
  "selfie_segmentation_solution_wasm_bin.js", "selfie_segmentation_solution_wasm_bin.wasm",
];
const DISK_BYTES = 12379063;
const MIME = { ".js": "text/javascript; charset=utf-8", ".wasm": "application/wasm" };

function source() {
  const u = process.env.FABLECUT_TEST_BGCUT_URL, h = process.env.FABLECUT_TEST_BGCUT_SHA512;
  if (u && h) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(u)) throw new Error("FABLECUT_TEST_BGCUT_URL must be http://127.0.0.1:<port>/…");
    return { url: u, sha512: h };
  }
  return { url: URL_PINNED, sha512: SHA512_PINNED };
}

/** Files of a .tar (ustar): {name: Buffer}. Only regular files; names as stored. */
function untar(buf) {
  const out = {};
  for (let o = 0; o + 512 <= buf.length;) {
    const h = buf.subarray(o, o + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(345, 500);
    const name = (prefix ? prefix + "/" : "") + str(0, 100);
    if (!Number.isFinite(size) || size < 0 || o + 512 + size > buf.length) throw new Error("the download is not a valid package");
    if (type === "0" || type === "\0") out[name] = buf.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

function createBgCutout({ dataDir }) {
  const root = path.join(dataDir, "models", "bg-cutout");
  const dir = path.join(root, VERSION);
  const state = { running: null, loaded: 0, total: DOWNLOAD_BYTES, error: "" };

  const have = () => FILES.every((f) => fs.existsSync(path.join(dir, f))) && fs.existsSync(path.join(dir, "ok.json"));

  function status() {
    return {
      have: have(), downloading: !!state.running, loaded: state.loaded, total: state.total, error: state.error,
      downloadBytes: DOWNLOAD_BYTES, diskBytes: DISK_BYTES,
      downloadMB: Math.round(DOWNLOAD_BYTES / 1e5) / 10, diskMB: Math.round(DISK_BYTES / 1e6),
      version: VERSION, from: "registry.npmjs.org (@mediapipe/selfie_segmentation, Apache-2.0)",
    };
  }

  async function download() {
    const { url, sha512 } = source();
    const res = await fetch(url, { redirect: "error" });
    if (!res.ok) throw new Error("download failed: HTTP " + res.status);
    const declared = Number(res.headers.get("content-length")) || DOWNLOAD_BYTES;
    if (declared > MAX_BYTES) throw new Error("the download is bigger than expected");
    state.total = declared;
    const parts = [];
    let n = 0;
    for await (const chunk of res.body) {
      n += chunk.length;
      if (n > MAX_BYTES) throw new Error("the download is bigger than expected");
      parts.push(Buffer.from(chunk));
      state.loaded = n;
    }
    const tgz = Buffer.concat(parts);
    const got = crypto.createHash("sha512").update(tgz).digest("base64");
    if (got !== sha512) throw new Error("the download didn't match the expected file (checksum), so it wasn't used");
    const files = untar(zlib.gunzipSync(tgz));
    const tmp = dir + ".part-" + process.pid;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    for (const f of FILES) {
      const body = files["package/" + f];
      if (!body) throw new Error("the package is missing " + f);
      fs.writeFileSync(path.join(tmp, f), body);
    }
    fs.writeFileSync(path.join(tmp, "ok.json"), JSON.stringify({ version: VERSION, sha512, from: url, at: new Date().toISOString() }, null, 2));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    fs.renameSync(tmp, dir);
  }

  /** Start the one download (the user pressed the button). Resolves when it ends. */
  function get() {
    if (have()) return Promise.resolve(status());
    if (!state.running) {
      state.loaded = 0; state.error = "";
      state.running = download()
        .catch((e) => { state.error = String((e && e.message) || e); })
        .finally(() => { state.running = null; });
    }
    return state.running.then(status);
  }

  /** A downloaded file to serve to the editor, or null. Only the 9 known names. */
  function file(name) {
    if (!FILES.includes(name) || !have()) return null;
    return { path: path.join(dir, name), type: MIME[path.extname(name)] || "application/octet-stream" };
  }

  return { status, get, file, dir };
}

module.exports = { createBgCutout, untar, VERSION, URL_PINNED, SHA512_PINNED, DOWNLOAD_BYTES, DISK_BYTES, FILES };
