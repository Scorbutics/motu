// The Android app these scripts run on WjASM: the environment, then local.env here (KEY=VALUE lines, not
// committed), which the environment wins over. Used by the Node scripts, and by env.sh (node app.js <key>).
//   APP             the Android app (its unit-test classpath: $APP/motu/android/build/classpath.txt, or CLASSPATH_FILE)
//   MOTU_HOME       the app's motu side, when it is not $APP/motu/android (motuHome in motu.gradle)
//   CLASSPATH_FILE  that classpath, one entry per line (motu's motuClasspath task)
//   WEBN            fonts and ICU data for native graphics (default: $APP/motu/android/build/web/native, motu's stage)
//   JVM_MOUNTS      host directories the JVM sees, comma-separated (default: computed, see mounts())
// WjASM's own (PLAYWRIGHT, …) are in its local.env: require("./wjasm.js").env.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const wjasm = require("./wjasm.js");

const LOCAL = path.join(__dirname, "local.env");
let loaded = false;
function load() {
  if (!loaded) {
    loaded = true;
    wjasm.env.load();
    if (fs.existsSync(LOCAL)) {
      for (const line of fs.readFileSync(LOCAL, "utf8").split("\n")) {
        const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
        if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "").replace(/^~(?=\/)/, os.homedir());
      }
    }
  }
  return process.env;
}

function need(key) {
  const v = load()[key];
  if (!v) throw new Error(`${key} is not set: put it in ${LOCAL} (KEY=VALUE), or in the environment`);
  return v;
}

const motuHome = () => load().MOTU_HOME || path.join(need("APP"), "motu/android");
const classpathFile = () => load().CLASSPATH_FILE || path.join(motuHome(), "build/classpath.txt");
const classpath = () => fs.readFileSync(classpathFile(), "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
const webn = () => load().WEBN || path.join(motuHome(), "build/web/native");

// The host directories mounted into the JVM, at the same paths (the classpath and Robolectric's config use
// absolute ones): WjASM's (its checkout, ~/.gradle, ~/.m2), the app's repository, and the directory of any
// classpath entry outside those.
function mounts() {
  if (load().JVM_MOUNTS) return process.env.JVM_MOUNTS.split(",").filter(Boolean);
  const app = need("APP");
  let appRoot = app;
  try { appRoot = execFileSync("git", ["-C", app, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim(); } catch { /* not a repository */ }
  const roots = [...wjasm.env.mounts(), appRoot];
  // Its motu side when that is not in its repository: the fonts and ICU data are read from there.
  if (!roots.some((r) => webn().startsWith(r + "/"))) roots.push(webn());
  for (const e of fs.existsSync(classpathFile()) ? classpath() : []) {
    if (!roots.some((r) => e === r || e.startsWith(r + "/"))) roots.push(path.dirname(e));
  }
  return [...new Set(roots)];
}

module.exports = { load, need, motuHome, classpathFile, classpath, webn, mounts };

// node app.js <APP|CLASSPATH_FILE|WEBN|JVM_MOUNTS|other key>: the value, for shell scripts.
if (require.main === module) {
  const key = process.argv[2];
  try {
    const v = key === "JVM_MOUNTS" ? mounts().join(",") : key === "CLASSPATH_FILE" ? classpathFile() : key === "WEBN" ? webn() : need(key);
    process.stdout.write(v + "\n");
  } catch (e) { console.error(e.message); process.exit(2); }
}
