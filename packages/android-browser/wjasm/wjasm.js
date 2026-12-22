// Where WjASM is (the JVM these scripts run Android on): $WJASM, else ~/dev/WjASM. Its tools/env.js reads
// its own settings (local.env there: PLAYWRIGHT, …); the app's are app.js's.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const given = path.resolve(process.env.WJASM || path.join(os.homedir(), "dev/WjASM"));
const root = fs.existsSync(given) ? fs.realpathSync(given) : given; // the real path: the JVM mounts that one
if (!fs.existsSync(path.join(root, "build.sh")) || !fs.existsSync(path.join(root, "snap/jvm-node.js"))) {
  throw new Error(`WJASM=<the WjASM checkout>: ${root} is not one`);
}
module.exports = { root, env: require(path.join(root, "tools/env.js")) };
