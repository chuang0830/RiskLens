import process from "node:process";
import { Buffer } from "node:buffer";
import { createECDH } from "node:crypto";
import { writeFileSync } from "node:fs";
const { VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT } = process.env;
if (
  !/^(mailto:|https:\/\/)\S+$/.test(VAPID_SUBJECT || "") ||
  !/^[\w-]{43}$/.test(VAPID_PRIVATE_KEY || "")
)
  throw Error("Check VAPID_SUBJECT and VAPID_PRIVATE_KEY");
const key = createECDH("prime256v1");
key.setPrivateKey(Buffer.from(VAPID_PRIVATE_KEY, "base64url"));
if (key.getPublicKey("base64url") !== VAPID_PUBLIC_KEY)
  throw Error("VAPID key pair mismatch");
writeFileSync(
  process.argv[2],
  JSON.stringify({ VAPID_PUBLIC_KEY, VAPID_SUBJECT, VAPID_PRIVATE_KEY }),
  { mode: 0o600 },
);
