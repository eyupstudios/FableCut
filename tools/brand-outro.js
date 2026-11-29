#!/usr/bin/env node
/* Create Summat's bridge for the brand kit outro / intro (29 Nov): reads {doc, kit, what?: "outro"|"intro",
   template? (intro), vertical?, seconds?, start?} as JSON on
   stdin, writes {doc, comp, clip} on stdout - the project with the end card placed (templates.js brandOutro, the
   same code as the Editor's own "End card — Brand kit" templates and the addBrandOutro op). Nothing is read or
   written on disk; the caller PUTs the doc back to the Editor. */
"use strict";
const T = require("../templates.js");

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { input += d; if (input.length > 50e6) { process.stderr.write("input too big\n"); process.exit(2); } });
process.stdin.on("end", () => {
  try {
    const req = JSON.parse(input || "{}");
    const doc = req.doc && typeof req.doc === "object" ? req.doc : { media: [], comps: [], clips: [] };
    doc.clips = doc.clips || [];
    const end = Math.max(0, ...doc.clips.map((c) => (+c.start || 0) + (+c.duration || 0)));
    const { comp, clip } = req.what === "intro"
      ? T.brandIntro(doc, req.kit || {}, { template: req.template, vertical: !!req.vertical, start: typeof req.start === "number" ? req.start : 0, track: req.track || "V2" })
      : T.brandOutro(doc, req.kit || {}, { vertical: !!req.vertical, seconds: req.seconds,
          start: typeof req.start === "number" ? req.start : end, track: req.track || "V2" });
    doc.clips.push(clip);
    process.stdout.write(JSON.stringify({ doc, comp: comp.id, clip: clip.id, seconds: comp.duration }));
  } catch (err) {
    process.stderr.write(String(err && err.message || err) + "\n");
    process.exit(1);
  }
});
