/* Create Summat (8 Dec 2026, Steve): the editor's online extras.
   - Fonts: every font the editor offers or uses ships in library/fonts with its licence; nothing
     is loaded from Google Fonts (or anywhere else).
   - Background cut-out: its model downloads ONLY when the user presses "Get background cut-out"
     (its size shown first), from one pinned address, checked, into the data folder; never at
     start-up or in the background; the editor then loads it from this PC.
   - No request leaves the PC when the editor starts, even with a project that uses a font the
     editor doesn't have and a clip with the cut-out switched on (a real browser, every request
     watched - skipped where Playwright isn't installed).
   A local stand-in for the npm registry (FABLECUT_TEST_BGCUT_URL, loopback only) counts every
   download; the real registry is never contacted. Sandbox only: own ports and temp data dirs. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const zlib = require("node:zlib");
const { ROOT, makeDataDir, seedProject, startServer } = require("./helpers");
const BG = require("../bg-cutout");

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const NO_WATCH = { FABLECUT_NO_FS_WATCH: "1" };
const FONT_DIR = path.join(ROOT, "library", "fonts");
const fontFiles = () => fs.readdirSync(FONT_DIR).filter((f) => /\.(woff2?|ttf|otf)$/i.test(f));
const bundled = () => new Set(fontFiles().map((f) => f.replace(/\.[^.]+$/, "")));
function arrayIn(src, name) {
  const m = src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
  assert.ok(m, name);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/* ── a stand-in package, the same shape as the real one ── */
function tarEntry(name, body) {
  const h = Buffer.alloc(512);
  h.write(name, 0, "utf8");
  h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
  h.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
  h.write("00000000000\0", 136);
  h.write("        ", 148); h.write("0", 156); h.write("ustar\0", 257); h.write("00", 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([h, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}
const FAKE_JS = `window.SelfieSegmentation = class { constructor(o) { window.__bgcutLocate = o.locateFile("selfie_segmentation.binarypb"); }
  setOptions() {} onResults() {} send() { return Promise.resolve(); } };`;
function fakePackage() {
  const parts = BG.FILES.map((f) => tarEntry("package/" + f, Buffer.from(f === "selfie_segmentation.js" ? FAKE_JS : "fake " + f)));
  parts.push(tarEntry("package/README.md", Buffer.from("not kept")), Buffer.alloc(1024));
  const tgz = zlib.gzipSync(Buffer.concat(parts));
  return { tgz, sha512: crypto.createHash("sha512").update(tgz).digest("base64") };
}
/** The stand-in registry: serves `body` at /pkg.tgz and counts every request. */
async function fakeRegistry(t, body) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": body.length });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { hits, url: `http://127.0.0.1:${server.address().port}/pkg.tgz` };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v || Date.now() > end) return v; await wait(50); }
}

/* ═══════════════ fonts ═══════════════ */
test("every font the editor offers or uses is bundled (or a system font), with its licence", () => {
  const app = read("app.js");
  const system = new Set(arrayIn(app, "SYSTEM_FONTS"));
  const have = bundled();
  const named = new Set([...arrayIn(app, "BUNDLED_FONTS"), ...arrayIn(app, "FONT_CUT_DEFAULT")]);
  for (const f of fs.readdirSync(ROOT).filter((n) => n.endsWith(".js")))
    for (const m of read(f).matchAll(/\bfont:\s*"([^"]+)"/g)) named.add(m[1]);
  for (const m of read("tools/brand-outro.js").matchAll(/\bfont:\s*"([^"]+)"/g)) named.add(m[1]);
  assert.ok(named.has("Cinzel") && named.has("Lobster") && named.has("Roboto Condensed") && named.has("Permanent Marker"));
  for (const name of named) assert.ok(system.has(name) || have.has(name), `"${name}" is neither a system font nor in library/fonts`);
  for (const name of arrayIn(app, "BUNDLED_FONTS")) assert.ok(have.has(name), `BUNDLED_FONTS lists "${name}" but there is no file`);

  const index = read("library/fonts/LICENSES.md");
  for (const fam of have) {
    const lic = path.join(FONT_DIR, "licenses", fam + ".txt");
    assert.ok(fs.existsSync(lic), `no licence text for ${fam}`);
    const text = fs.readFileSync(lic, "utf8");
    assert.match(text, /Copyright/i, fam);
    if (fam === "Permanent Marker") assert.match(text, /Apache License\s+Version 2\.0/);
    else assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/i, fam);
    assert.ok(index.includes(`| ${fam} |`), `LICENSES.md doesn't list ${fam}`);
  }
});

test("the editor never asks Google Fonts (or any server) for a font", () => {
  const app = read("app.js");
  for (const bad of ["fonts.googleapis.com", "fonts.gstatic.com", "GOOGLE_FONT_STYLES", "data-gfont", "gfont-load", "googleLoaded"])
    assert.ok(!app.includes(bad), `app.js still has ${bad}`);
  assert.doesNotMatch(read("index.html") + read("style.css"), /fonts\.googleapis|fonts\.gstatic|@import\s+url\(\s*["']?https?:/);
});

test("the only web addresses in the editor's code are known ones", () => {
  // host -> the files allowed to name it. Anything new that reaches the web has to be added here on purpose.
  const allowed = {
    "localhost": null, "127.0.0.1": null, "www.w3.org": null,          // the PC itself; XML namespaces (no request)
    "registry.npmjs.org": ["bg-cutout.js"],                              // the cut-out model, on the button only
    "cdn.jsdelivr.net": ["transcribe.js"],                               // speech-to-text library, when you transcribe
  };
  const files = fs.readdirSync(ROOT).filter((n) => /\.(js|html|css)$/.test(n));
  for (const f of files) {
    for (const m of read(f).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
      const host = m[1].toLowerCase();
      assert.ok(host in allowed, `${f} names ${host}`);
      if (allowed[host]) assert.ok(allowed[host].includes(f), `${f} names ${host}`);
    }
  }
  const app = read("app.js");
  assert.ok(!app.includes("@mediapipe/selfie_segmentation"), "the cut-out must not load from a CDN");
  assert.match(app, /const base = "\/models\/bg-cutout";/);
});

/* ═══════════════ background cut-out ═══════════════ */
test("the cut-out package is the pinned one, and only its runtime files are kept", () => {
  assert.equal(BG.URL_PINNED, "https://registry.npmjs.org/@mediapipe/selfie_segmentation/-/selfie_segmentation-0.1.1675465747.tgz");
  assert.equal(BG.SHA512_PINNED.length, 88);
  assert.equal(BG.DOWNLOAD_BYTES, 4049373);
  assert.equal(BG.FILES.length, 9);
  const { tgz } = fakePackage();
  const files = BG.untar(zlib.gunzipSync(tgz));
  assert.equal(files["package/selfie_segmentation.binarypb"].toString(), "fake selfie_segmentation.binarypb");
});

test("nothing downloads at start-up; the size is shown; only the editor page's button starts it", async (t) => {
  const pkg = fakePackage();
  const reg = await fakeRegistry(t, pkg.tgz);
  const dir = makeDataDir(t);
  const { base, port } = await startServer(t, dir, { ...NO_WATCH, FABLECUT_TEST_BGCUT_URL: reg.url, FABLECUT_TEST_BGCUT_SHA512: pkg.sha512 });
  await wait(1500);
  assert.deepEqual(reg.hits, [], "the server downloaded something at start-up");

  const st = await (await fetch(base + "/api/bgcut")).json();
  assert.equal(st.have, false);
  assert.equal(st.downloading, false);
  assert.equal(st.downloadBytes, 4049373);
  assert.equal(st.downloadMB, 4);
  assert.equal(st.diskMB, 12);
  assert.equal((await fetch(base + "/models/bg-cutout/selfie_segmentation.js")).status, 404);

  // a script or an agent's tool (no Origin header): refused, nothing fetched
  const noOrigin = await fetch(base + "/api/bgcut/get", { method: "POST" });
  assert.equal(noOrigin.status, 403);
  await noOrigin.arrayBuffer();
  // another site's page: refused by the server's Origin check
  const otherSite = await new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/api/bgcut/get", method: "POST", headers: { Origin: "https://evil.example" } },
      (res) => { res.resume(); resolve(res.statusCode); });
    r.end();
  });
  assert.equal(otherSite, 403);
  await wait(300);
  assert.deepEqual(reg.hits, [], "a refused request still downloaded");

  // the editor page's button (same-origin POST carries the editor's Origin)
  const go = await new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/api/bgcut/get", method: "POST", headers: { Origin: base } },
      (res) => { let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => resolve({ code: res.statusCode, body: JSON.parse(b) })); });
    r.end();
  });
  assert.equal(go.code, 202);
  const done = await until(async () => { const s = await (await fetch(base + "/api/bgcut")).json(); return s.have && s; });
  assert.ok(done, "the download didn't finish");
  assert.deepEqual(reg.hits, ["/pkg.tgz"], "exactly one download");
  const kept = fs.readdirSync(path.join(dir, "models", "bg-cutout", BG.VERSION)).sort();
  assert.deepEqual(kept, [...BG.FILES, "ok.json"].sort(), "only the runtime files are kept");
  const js = await fetch(base + "/models/bg-cutout/selfie_segmentation.js");
  assert.equal(js.status, 200);
  assert.match(js.headers.get("content-type"), /javascript/);
  assert.equal(await js.text(), FAKE_JS);
  const wasm = await fetch(base + "/models/bg-cutout/selfie_segmentation_solution_simd_wasm_bin.wasm");
  assert.equal(wasm.headers.get("content-type"), "application/wasm");
  await wasm.arrayBuffer();
  assert.equal((await fetch(base + "/models/bg-cutout/README.md")).status, 404, "only the known files are served");

  // pressing it again: already here, no second download
  await new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/api/bgcut/get", method: "POST", headers: { Origin: base } }, (res) => { res.resume(); res.on("end", resolve); });
    r.end();
  });
  await wait(300);
  assert.equal(reg.hits.length, 1);
});

test("a download that doesn't match the pinned checksum is thrown away", async (t) => {
  const pkg = fakePackage();
  const reg = await fakeRegistry(t, Buffer.concat([pkg.tgz, Buffer.from("tampered")]));
  const dir = makeDataDir(t);
  const { base, port } = await startServer(t, dir, { ...NO_WATCH, FABLECUT_TEST_BGCUT_URL: reg.url, FABLECUT_TEST_BGCUT_SHA512: pkg.sha512 });
  await new Promise((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/api/bgcut/get", method: "POST", headers: { Origin: base } }, (res) => { res.resume(); res.on("end", resolve); });
    r.end();
  });
  const st = await until(async () => { const s = await (await fetch(base + "/api/bgcut")).json(); return !s.downloading && s.error && s; });
  assert.ok(st, "no error reported");
  assert.match(st.error, /didn't match/);
  assert.equal(st.have, false);
  assert.equal(fs.existsSync(path.join(dir, "models", "bg-cutout", BG.VERSION)), false, "nothing kept");
});

test("the test hook only accepts a loopback address", () => {
  const keep = { u: process.env.FABLECUT_TEST_BGCUT_URL, h: process.env.FABLECUT_TEST_BGCUT_SHA512 };
  try {
    process.env.FABLECUT_TEST_BGCUT_URL = "https://example.com/x.tgz";
    process.env.FABLECUT_TEST_BGCUT_SHA512 = "x";
    const c = BG.createBgCutout({ dataDir: fs.mkdtempSync(path.join(require("os").tmpdir(), "bgcut-")) });
    return c.get().then((s) => assert.match(s.error, /must be http:\/\/127\.0\.0\.1/));
  } finally {
    if (keep.u === undefined) delete process.env.FABLECUT_TEST_BGCUT_URL; else process.env.FABLECUT_TEST_BGCUT_URL = keep.u;
    if (keep.h === undefined) delete process.env.FABLECUT_TEST_BGCUT_SHA512; else process.env.FABLECUT_TEST_BGCUT_SHA512 = keep.h;
  }
});

/* ═══════════════ the real editor in a browser ═══════════════ */
let playwright = null;
try { playwright = require("playwright"); } catch { }
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("starting the editor sends nothing off this PC; the model comes only from pressing the button",
  { skip: !playwright && "needs Playwright (a browser) - not installed here", timeout: 120_000 }, async (t) => {
    const pkg = fakePackage();
    const reg = await fakeRegistry(t, pkg.tgz);
    const project = seedProject({
      media: [{ id: "m_p", name: "p.png", kind: "image", src: "/media/p.png" }],
      clips: [
        { id: "c_p", mediaId: "m_p", kind: "image", track: "V1", start: 0, in: 0, duration: 5, props: { bgRemove: true } },
        { id: "c_t1", kind: "text", track: "V2", start: 0, in: 0, duration: 5, props: { text: "Bundled", font: "Lobster" } },
        { id: "c_t2", kind: "text", track: "V3", start: 0, in: 0, duration: 5, props: { text: "Not here", font: "Some Font Nobody Bundled" } },
      ],
    });
    const dir = makeDataDir(t, project);
    fs.mkdirSync(path.join(dir, "media"), { recursive: true });
    fs.writeFileSync(path.join(dir, "media", "p.png"), PNG_1PX);
    const { base } = await startServer(t, dir, { ...NO_WATCH, FABLECUT_TEST_BGCUT_URL: reg.url, FABLECUT_TEST_BGCUT_SHA512: pkg.sha512 });
    const mine = new URL(base).host;

    const browser = await playwright.chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    t.after(() => browser.close());
    const context = await browser.newContext();
    const offPc = [], local = [];
    // every request the page or its workers make, refused unless it is this editor on this PC
    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.protocol === "data:" || u.protocol === "blob:" || u.host === mine) { local.push(u.pathname); return route.continue(); }
      offPc.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    page.on("request", (r) => { const u = new URL(r.url()); if (!/^(data|blob):$/.test(u.protocol) && u.host !== mine && !offPc.includes(r.url())) offPc.push(r.url()); });
    await page.goto(base + "/", { waitUntil: "load" });
    await page.waitForFunction(() => typeof runtime !== "undefined" && runtime.customFonts.includes("Lobster"), null, { timeout: 30_000 });
    await wait(4000);   // let the start-up settle: library, fonts, the first frames with the cut-out clip
    assert.deepEqual(offPc, [], "requests left the PC at start-up");
    assert.deepEqual(reg.hits, [], "the cut-out model downloaded at start-up");
    assert.equal(await page.evaluate(() => ensureFont("Some Font Nobody Bundled")), false, "an unknown font is not fetched");
    assert.equal(await page.evaluate(() => ensureFont("Lobster")), true);
    assert.ok(!local.some((p) => p.startsWith("/models/")), "the browser asked for the model before it was downloaded");

    // the user selects the clip: the inspector shows the size, then the button is pressed
    await page.evaluate(() => selectClip("c_p"));
    const button = page.locator('[data-action="bgcut-get"]');
    await button.waitFor({ timeout: 10_000 });
    assert.match(await button.textContent(), /Get background cut-out \(4\.0 MB\)/);
    assert.match(await page.locator("#inspector").textContent(), /one-time download: 4\.0 MB\s+\(12 MB on disk\)/);
    assert.deepEqual(reg.hits, [], "showing the button downloaded something");
    await button.click();
    await until(async () => (await (await fetch(base + "/api/bgcut")).json()).have);
    assert.deepEqual(reg.hits, ["/pkg.tgz"], "exactly one download, after the press");
    // the editor now loads it from this PC
    await page.waitForFunction(() => window.__bgcutLocate, null, { timeout: 15_000 });
    assert.equal(await page.evaluate(() => window.__bgcutLocate), "/models/bg-cutout/selfie_segmentation.binarypb");
    assert.ok(local.includes("/models/bg-cutout/selfie_segmentation.js"));
    assert.deepEqual(offPc, [], "requests left the PC");
  });
