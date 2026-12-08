/* Remux MP4-family files in ./media with `+faststart` so the moov atom leads
   the file — without it <video> stalls for seconds probing over Range
   requests. Used by POST /api/upload and the local-file import. Needs ffmpeg on
   PATH; without it (or for other extensions) this is a no-op. */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync, execFile } = require("child_process");

const FASTSTART_EXT = new Set([".mp4", ".mov", ".m4v"]);

let hasFfmpeg = null;
function ffmpegAvailable() {
  if (hasFfmpeg == null) {
    try { hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0; }
    catch { hasFfmpeg = false; }
  }
  return hasFfmpeg;
}
function maybeFaststart(file) {
  if (!ffmpegAvailable() || !FASTSTART_EXT.has(path.extname(file).toLowerCase()))
    return Promise.resolve();
  const tmp = file + ".fs" + path.extname(file);
  return new Promise((resolve) => {
    execFile("ffmpeg", ["-y", "-i", file, "-c", "copy", "-movflags", "+faststart", tmp],
      { maxBuffer: 1 << 24 }, (err) => {
        if (err) { try { fs.rmSync(tmp, { force: true }); } catch {} return resolve(); }
        try { fs.rmSync(file); fs.renameSync(tmp, file); } catch { try { fs.rmSync(tmp, { force: true }); } catch {} }
        resolve();
      });
  });
}

module.exports = { maybeFaststart };
