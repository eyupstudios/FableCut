/* Brand kit outro (Create Summat, 29 Nov): the creator's logo, channel name and colours on an end card - 16:9 with
   everything in the LEFT third (YouTube's end-screen elements go in the right two thirds), 9:16 centred; filled from
   Create Summat's brand kit by templates.brandOutro, the addBrandOutro op and tools/brand-outro.js. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { spawnSync } = require("child_process");
const T = require("../templates.js");
const { makeDataDir, readProject, startMcp } = require("./helpers");

const doc = () => ({
  name: "B", width: 1920, height: 1080, fps: 30, revision: 1,
  media: [{ id: "m_v", name: "a.mp4", kind: "video", src: "/media/a.mp4", duration: 60 },
          { id: "m_logo", name: "logo.png", kind: "image", src: "/media/logo.png" }],
  comps: [],
  clips: [{ id: "c_v", mediaId: "m_v", kind: "video", track: "V1", start: 0, in: 0, duration: 60 }],
});
const KIT = { channel: "@PixelPete", outro_text: "New video every Friday", font: "Poppins", logo: "m_logo",
              colours: { primary: "#FF4D4D", background: "#101820", text: "#FFFFEE" } };
const byId = (comp, id) => comp.clips.find((c) => c.id === id);

test("both brand kit end cards are valid templates in their own group", () => {
  for (const id of ["brand-end-card", "brand-end-card-vertical"]) {
    const t = T.findTemplate(id);
    assert.ok(t && T.normalizeTemplate(t, true), id);
    assert.equal(t.group, "Brand kit");
    assert.deepEqual(t.fields.map((f) => f.key), ["logo", "channel", "heading", "accent", "text", "background"]);
  }
  assert.deepEqual([T.findTemplate("brand-end-card").width, T.findTemplate("brand-end-card").height], [1920, 1080]);
  assert.deepEqual([T.findTemplate("brand-end-card-vertical").width, T.findTemplate("brand-end-card-vertical").height], [1080, 1920]);
});

test("16:9: everything sits in the left third, the right two thirds stay free for YouTube's end screen", () => {
  const t = T.findTemplate("brand-end-card");
  const third = -t.width / 2 + t.width / 3;                  // x of the line between the left third and the rest
  for (const c of t.clips) {
    const x = c.props.x || 0;
    const half = c.kind === "text" ? c.props.boxW / 2 : c.kind === "shape" ? Math.max(...c.props.shapes.map((s) => s.w)) / 2
      : (1920 * c.props.scale) / 2;                          // a logo at its scale, at most this wide
    assert.ok(x + half <= third + 1, `${c.id} reaches ${x + half} (the third ends at ${third})`);
  }
});

test("9:16: centred", () => {
  for (const c of T.findTemplate("brand-end-card-vertical").clips) assert.equal(c.props.x || 0, 0, c.id);
});

test("the kit fills it: name, line, colours, font, logo; placed after the video", () => {
  const d = doc();
  const { comp, clip } = T.brandOutro(d, KIT, { start: 60 });
  assert.equal(byId(comp, "channel").props.text, "@PixelPete");
  assert.equal(byId(comp, "heading").props.text, "New video every Friday");
  assert.equal(byId(comp, "stripe").props.shapes[0].fill, "#FF4D4D");
  assert.equal(comp.background, "#101820");
  assert.equal(byId(comp, "channel").props.color, "#FFFFEE");
  assert.equal(byId(comp, "heading").props.color, "#FFFFEE");
  assert.ok(comp.clips.filter((c) => c.kind === "text").every((c) => c.props.font === "Poppins"));
  assert.equal(byId(comp, "logo").mediaId, "m_logo");
  assert.equal(byId(comp, "logo").kind, "image", "a png logo is an image clip");
  assert.equal(clip.start, 60);
  assert.equal(comp.duration, 20);
  assert.ok(!d.media.some((m) => /placeholder/.test(m.src)), "the placeholder logo isn't left in the project");
});

test("no logo in the kit: no logo at all (never the placeholder on a creator's video)", () => {
  for (const kit of [{ channel: "@x" }, { channel: "@x", logo: "m_missing" }]) {
    const d = doc();
    const { comp } = T.brandOutro(d, kit);
    assert.equal(byId(comp, "logo"), undefined);
    assert.ok(!comp.template.fields.some((f) => f.key === "logo"));
    assert.ok(!d.media.some((m) => /placeholder/.test(m.src)));
    assert.equal(d.media.length, 2);
  }
});

test("lengths: 16:9 10-20 s (20 by default), 9:16 5-15 s (10); bad colours and fonts are ignored", () => {
  const len = (kit, o) => T.brandOutro(doc(), kit, o).comp.duration;
  assert.equal(len({}, {}), 20);
  assert.equal(len({}, { seconds: 3 }), 10);
  assert.equal(len({}, { seconds: 45 }), 20);
  assert.equal(len({}, { seconds: 14 }), 14);
  assert.equal(len({}, { vertical: true }), 10);
  assert.equal(len({}, { vertical: true, seconds: 30 }), 15);
  const { comp } = T.brandOutro(doc(), { colours: { primary: "red", background: "url(x)" }, font: "x;}<script>" });
  assert.equal(byId(comp, "stripe").props.shapes[0].fill, "#b6f23a");
  assert.equal(comp.background, "#0b0b12");
  assert.equal(byId(comp, "channel").props.font, "Montserrat");
  assert.equal(byId(comp, "channel").props.text, "@yourchannel", "no name in the kit: the template's own");
});

test("a longer outro holds the middle; the exit keeps its timing", () => {
  const { comp } = T.brandOutro(doc(), KIT, { seconds: 15 });
  assert.equal(comp.duration, 15);
  assert.equal(byId(comp, "channel").start + byId(comp, "channel").duration, 15);
  assert.equal(comp.template.hold, 14.4);
});

test("agent op addBrandOutro: at the end of the timeline by default", async (t) => {
  const dir = makeDataDir(t, doc());
  const mcp = startMcp(t, dir);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  const r = await mcp.callTool("fablecut_patch_project", { ops: [{ op: "addBrandOutro", kit: KIT, id: "c_out" }] });
  assert.equal(r.isError, false, r.text);
  const d = readProject(dir);
  const c = d.clips.find((x) => x.id === "c_out");
  assert.equal(c.start, 60);
  assert.equal(c.kind, "comp");
  const comp = d.comps.find((x) => x.id === c.compId);
  assert.equal(comp.template.id, "brand-end-card");
  assert.equal(byId(comp, "channel").props.text, "@PixelPete");
  const v = await mcp.callTool("fablecut_patch_project", { ops: [{ op: "addBrandOutro", kit: KIT, vertical: true, start: 5, track: "V3" }] });
  assert.equal(v.isError, false, v.text);
  const d2 = readProject(dir);
  assert.ok(d2.comps.some((x) => x.template && x.template.id === "brand-end-card-vertical"));
});

test("tools/brand-outro.js: Create Summat's bridge, JSON in, the project with the outro out", () => {
  const run = (req) => spawnSync(process.execPath, [path.join(__dirname, "..", "tools", "brand-outro.js")], { input: JSON.stringify(req), encoding: "utf8" });
  const r = run({ doc: doc(), kit: KIT });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const clip = out.doc.clips.find((c) => c.id === out.clip);
  assert.equal(clip.start, 60);
  assert.equal(out.seconds, 20);
  assert.ok(out.doc.comps.some((c) => c.id === out.comp));
  const bad = run("not an object");
  assert.equal(bad.status, 0, "a string request is an empty doc: the template's own card");
  const broken = spawnSync(process.execPath, [path.join(__dirname, "..", "tools", "brand-outro.js")], { input: "{oops", encoding: "utf8" });
  assert.equal(broken.status, 1);
});

/* ── The brand kit intro (29 Nov): a logo animation filled from the kit, a card of its own in front ── */
test("intro: the kit's logo animation in front, the video moved along by its length", () => {
  const d = doc();
  d.markers = [{ t: 30, label: "x" }];
  const { comp, clip } = T.brandIntro(d, KIT, { template: "logo-lines" });
  assert.equal(comp.template.id, "logo-lines");
  assert.equal(clip.start, 0);
  assert.equal(byId(comp, "logo").mediaId, "m_logo");
  assert.equal(byId(comp, "tagline").props.text, "@PixelPete");
  assert.equal(byId(comp, "lines").props.shapes[0].stroke, "#FF4D4D");
  assert.equal(comp.background, "#101820", "a card in the kit's background colour, not see-through");
  assert.equal(d.clips.find((c) => c.id === "c_v").start, comp.duration, "the video starts after the intro");
  assert.equal(d.markers[0].t, 30 + comp.duration);
  assert.ok(!d.media.some((m) => /placeholder/.test(m.src)));
});

test("intro: no logo in the kit means Logo — Ring with the name only; vertical is a 9:16 card", () => {
  const d = doc();
  const { comp } = T.brandIntro(d, { channel: "@x", colours: { primary: "#00FF00" } }, { template: "logo-slam", vertical: true });
  assert.equal(comp.template.id, "logo-ring");
  assert.equal(byId(comp, "logo"), undefined);
  assert.equal(byId(comp, "brand").props.text, "@x");
  assert.deepEqual([comp.width, comp.height], [1080, 1920]);
  assert.equal(comp.background, "#0b0b12");
  assert.equal(T.brandIntro(doc(), KIT, { template: "nonsense" }).comp.template.id, "logo-ring");
});

test("agent op addBrandIntro: moves the timeline, refuses to move a locked clip unless forced", async (t) => {
  const p = doc();
  p.clips.push({ id: "c_lock", kind: "text", track: "V3", start: 10, duration: 2, locked: true, props: { text: "locked" } });
  const dir = makeDataDir(t, p);
  const mcp = startMcp(t, dir);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  let r = await mcp.callTool("fablecut_patch_project", { ops: [{ op: "addBrandIntro", kit: KIT, id: "c_in" }] });
  assert.equal(r.isError, true);
  assert.match(r.text, /locked/);
  r = await mcp.callTool("fablecut_patch_project", { ops: [{ op: "addBrandIntro", kit: KIT, id: "c_in", force: true, template: "logo-ring" }] });
  assert.equal(r.isError, false, r.text);
  const d = readProject(dir);
  assert.equal(d.clips.find((c) => c.id === "c_in").start, 0);
  assert.equal(d.clips.find((c) => c.id === "c_v").start, 4);
});

test("tools/brand-outro.js also makes the intro", () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, "..", "tools", "brand-outro.js")], { input: JSON.stringify({ doc: doc(), kit: KIT, what: "intro", template: "logo-slam" }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.doc.clips.find((c) => c.id === out.clip).start, 0);
  assert.equal(out.doc.clips.find((c) => c.id === "c_v").start, out.seconds);
});
