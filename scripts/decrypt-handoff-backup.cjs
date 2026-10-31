// Decrypt the handoff secrets backup (AES-256-GCM).
// Usage: node scripts/decrypt-handoff-backup.cjs <encrypted.bin> <outDir>
// Passphrase is DERIVED — see docs/agent-handoff/SECRETS_INVENTORY.md.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const [, , inFile, outDir] = process.argv;
if (!inFile || !outDir) {
  console.error(
    "usage: node decrypt-handoff-backup.cjs <encrypted.bin> <outDir>",
  );
  process.exit(1);
}

// The passphrase source is intentionally NOT stored here. Read it from the
// operator (env var LOOK_HANDOFF_PASSPHRASE_SOURCE) so this script itself
// never contains the secret.
const authCode = process.env.LOOK_HANDOFF_PASSPHRASE_SOURCE;
if (!authCode) {
  console.error(
    "Set LOOK_HANDOFF_PASSPHRASE_SOURCE to the passphrase source first",
  );
  console.error("(see SECRETS_INVENTORY.md for the derivation rule).");
  process.exit(1);
}
const key = crypto.scryptSync(authCode, "look-handoff-2026", 32);

const data = fs.readFileSync(inFile);
if (data.subarray(0, 7).toString() !== "LOOKBK1") {
  console.error("not a LOOKBK1 backup file");
  process.exit(1);
}
const iv = data.subarray(7, 19);
const tag = data.subarray(19, 35);
const enc = data.subarray(35);
const dec = crypto.createDecipheriv("aes-256-gcm", key, iv);
dec.setAuthTag(tag);
const raw = Buffer.concat([dec.update(enc), dec.final()]); // throws on bad passphrase

// parse entries: [1][nameLen u32][name][bufLen u32][buf]...
let off = 0;
let count = 0;
fs.mkdirSync(outDir, { recursive: true });
while (off < raw.length) {
  off += 1; // marker
  const nl = raw.readUInt32BE(off);
  off += 4;
  const name = raw.subarray(off, off + nl).toString("utf8");
  off += nl;
  const bl = raw.readUInt32BE(off);
  off += 4;
  const buf = raw.subarray(off, off + bl);
  off += bl;
  const out = path.join(outDir, name.split("/").join(path.sep));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  count += 1;
}
console.log(`OK: ${count} entries extracted to ${outDir}`);
