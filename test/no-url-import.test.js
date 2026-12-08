/* Create Summat (8 Dec 2026, Steve): the Editor never downloads anything from a web link.
   The "Import from URL" box, POST /api/import-url, import-url.js and the URL branch of
   fablecut_import_media are gone. This file proves:
   - the page offers no URL import (no button, no dialog, no URL box, no code calling the route);
   - the server and the MCP tool refuse web links and never contact them - a local web server
     stands in for "the internet" and must see zero requests, even with the old test-only
     loopback switch set;
   - importing files from this computer still works as before (the + Import upload, the
     Create Summat file picker's /api/import-path, and fablecut_import_media with a path).
   Sandbox only: every server gets its own port and temp data dir (test/helpers.js, guard.cjs). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { ROOT, makeDataDir, readProject, startServer, startMcp } = require("./helpers");

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const NO_WATCH = { FABLECUT_NO_FS_WATCH: "1" };
// The removed feature's test-only switch (it let URL imports reach 127.0.0.1). Set here on
// purpose: even with it on, nothing may be fetched.
const OLD_SWITCH = { FABLECUT_TEST_IMPORT_ALLOW_PRIVATE: "1" };

/** A stand-in for a web site, on 127.0.0.1; counts every request it receives. */
async function fakeWebsite(t) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(200, { "Content-Type": "video/mp4" });
    res.end("bytes-from-the-web");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { hits, url: `http://127.0.0.1:${server.address().port}` };
}

const mediaFiles = (dir) => {
  const m = path.join(dir, "media");
  return fs.existsSync(m) ? fs.readdirSync(m) : [];
};

test("the editor page offers no URL import", () => {
  const html = read("index.html");
  const app = read("app.js");
  const help = read("hover-help.js");
  for (const id of ["btnImportUrl", "importUrlOverlay", "importUrlInput", "btnDoImportUrl", "btnCancelImportUrl"])
    assert.ok(!html.includes(id), `index.html still has #${id}`);
  assert.doesNotMatch(html, /Import from URL|\+ URL\b|from a (web )?link/i, "no URL import wording on the page");
  assert.doesNotMatch(html, /<input[^>]*type="url"/i, "no web-link input box");
  assert.ok(!app.includes("/api/import-url"), "app.js still calls /api/import-url");
  assert.doesNotMatch(app, /importFromUrl|openImportUrl|importUrl/, "app.js still has URL import code");
  assert.doesNotMatch(help, /ImportUrl|Import from a link/, "hover help still describes a URL import");
  // the local import is still offered
  assert.match(html, /id="btnImport"[^>]*for="fileInput"/);
  assert.match(html, /id="fileInput"/);
});

test("the download code is gone and nothing requires it", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "import-url.js")), false, "import-url.js must be deleted");
  for (const f of fs.readdirSync(ROOT).filter((n) => n.endsWith(".js"))) {
    const src = read(f);
    assert.doesNotMatch(src, /require\(["']\.\/import-url["']\)|downloadImportUrl|\/api\/import-url/, `${f} still refers to the URL import`);
    assert.doesNotMatch(src, /require\(["'](node:)?https["']\)/, `${f} loads an https client`);
  }
});

test("POST /api/import-url no longer exists and fetches nothing", async (t) => {
  const web = await fakeWebsite(t);
  const dir = makeDataDir(t);
  const { base } = await startServer(t, dir, { ...NO_WATCH, ...OLD_SWITCH });
  for (const url of [web.url + "/clip.mp4", "https://example.com/a.mp4", "http://example.com/a.mp4"]) {
    const res = await fetch(base + "/api/import-url", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
    });
    await res.arrayBuffer();
    assert.notEqual(res.status, 200, url);
    assert.ok(res.status >= 400 && res.status < 500, `${url} → ${res.status}`);
  }
  // the Create Summat file-picker route takes local paths only
  const viaPath = await fetch(base + "/api/import-path", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FableCut-Client": "createsummat" },
    body: JSON.stringify({ path: web.url + "/clip.mp4" }),
  });
  assert.equal(viaPath.status, 400);
  await viaPath.arrayBuffer();
  assert.deepEqual(web.hits, [], "the server contacted a web link");
  assert.deepEqual(mediaFiles(dir), []);
});

test("fablecut_import_media refuses every kind of web link and fetches nothing", async (t) => {
  const web = await fakeWebsite(t);
  const dir = makeDataDir(t);
  const mcp = startMcp(t, dir, OLD_SWITCH);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  const tools = (await mcp.request("tools/list", {})).result.tools;
  const tool = tools.find((x) => x.name === "fablecut_import_media");
  assert.ok(tool, "the local import tool is still offered");
  assert.doesNotMatch(tool.description, /downloaded|https:\/\/ URL/i, "the tool no longer advertises URLs");
  const links = [
    web.url + "/clip.mp4", web.url.replace("http:", "https:") + "/clip.mp4",
    "https://example.com/a.mp4", "HTTP://EXAMPLE.COM/A.MP4", "ftp://example.com/a.mp4",
    "file:///etc/hosts.mp4", "data:video/mp4;base64,AAAA", "blob:https://example.com/x",
  ];
  for (const link of links) {
    const r = await mcp.callTool("fablecut_import_media", { path: link });
    assert.ok(r.isError, `accepted ${link}`);
    assert.match(r.text, /Web links can't be imported/, link);
  }
  assert.deepEqual(web.hits, [], "the MCP tool contacted a web link");
  assert.deepEqual(mediaFiles(dir), []);
  assert.equal(readProject(dir).media.length, 1, "a refused import must not add media");
});

test("local files still import as before: + Import upload, the file picker and the MCP tool", async (t) => {
  const dir = makeDataDir(t);
  const { base } = await startServer(t, dir, NO_WATCH);

  // + Import in the browser: the file's bytes are uploaded into media/
  const up = await fetch(base + "/api/upload?name=" + encodeURIComponent("my take.mp3"), { method: "POST", body: "audio-bytes" });
  assert.equal(up.status, 200);
  const upBody = await up.json();
  assert.match(upBody.src, /^\/media\/my(%20| )take\.mp3$/);
  assert.equal(fs.readFileSync(path.join(dir, "media", decodeURIComponent(upBody.src.slice(7))), "utf8"), "audio-bytes");

  // the Create Summat window's file picker: a path on this computer
  const outside = path.join(dir, "outside");
  fs.mkdirSync(outside);
  const pic = path.join(outside, "thumb.png");
  fs.writeFileSync(pic, "png-bytes");
  const viaPath = await fetch(base + "/api/import-path", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FableCut-Client": "createsummat" },
    body: JSON.stringify({ path: pic }),
  });
  assert.equal(viaPath.status, 200);
  const vp = await viaPath.json();
  assert.equal(vp.src, "/media/thumb.png");
  assert.equal(fs.readFileSync(path.join(dir, "media", "thumb.png"), "utf8"), "png-bytes");

  // the MCP tool with local paths: video, picture, svg, and a second copy of the same name
  const mcp = startMcp(t, dir);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  const want = [["clip.mp4", "video"], ["still.jpg", "image"], ["logo.svg", "svg"]];
  for (const [name, kind] of want) {
    const f = path.join(outside, name);
    fs.writeFileSync(f, name + "-bytes");
    const r = await mcp.callTool("fablecut_import_media", { path: f });
    assert.equal(r.isError, false, r.text);
    const entry = JSON.parse(r.text.replace(/^Imported → /, "").split("\n")[0]);
    assert.equal(entry.kind, kind, name);
    assert.equal(entry.src, "/media/" + name);
    assert.equal(fs.readFileSync(path.join(dir, "media", name), "utf8"), name + "-bytes");
  }
  const again = await mcp.callTool("fablecut_import_media", { path: path.join(outside, "clip.mp4") });
  assert.equal(again.isError, false, again.text);
  assert.match(again.text, /"src":"\/media\/clip_1\.mp4"/, "a second import of the same name gets its own copy, as before");

  const missing = await mcp.callTool("fablecut_import_media", { path: path.join(outside, "nope.mp4") });
  assert.ok(missing.isError);
  assert.match(missing.text, /File not found/);
  const bad = path.join(outside, "notes.txt");
  fs.writeFileSync(bad, "x");
  const unsupported = await mcp.callTool("fablecut_import_media", { path: bad });
  assert.ok(unsupported.isError);
  assert.match(unsupported.text, /Unsupported extension \.txt/);

  const doc = readProject(dir);
  assert.equal(doc.media.length, 1 + want.length + 1, "each MCP import registers one media entry");
});
