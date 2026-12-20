// Manual backup flow (src/service/backupFile.ts) and the native crypto check (src/service/backupTools.ts).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { loadTs } = require("./helpers/load-ts.cjs");

const noble = {
  "@noble/ciphers/aes.js": require("@noble/ciphers/aes.js"),
  "@noble/hashes/pbkdf2.js": require("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": require("@noble/hashes/sha2.js"),
  "@noble/hashes/utils.js": require("@noble/hashes/utils.js"),
};
const expoCrypto = {
  getRandomBytesAsync: async (n) => new Uint8Array(crypto.randomBytes(n)),
  digest: async (_a, d) => crypto.createHash("sha256").update(d).digest().buffer,
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
};
const nodeNative = {
  pbkdf2: async (p, s, c, l) => new Uint8Array(crypto.pbkdf2Sync(Buffer.from(p), Buffer.from(s), c, l, "sha256")),
  aesGcm: async (encrypt, key, nonce, aad, data) => {
    if (encrypt) {
      const c = crypto.createCipheriv("aes-256-gcm", key, nonce); c.setAAD(aad);
      return new Uint8Array(Buffer.concat([c.update(data), c.final(), c.getAuthTag()]));
    }
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", key, nonce); d.setAAD(aad);
      d.setAuthTag(data.subarray(data.length - 16));
      return new Uint8Array(Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]));
    } catch { return null; }
  },
};

function toolsModule() {
  return loadTs("service/backupTools.ts", { ...noble, "expo-crypto": expoCrypto, "./backupNative": { backupNative: null } });
}

test("native crypto is used only when it gives exactly the JavaScript bytes", async () => {
  const good = await toolsModule().backupTools(nodeNative);
  assert.equal(typeof good.pbkdf2, "function");
  assert.equal(typeof good.gcm, "function");
  const wrong = { ...nodeNative, pbkdf2: async (p, s, c, l) => new Uint8Array(l) };
  const fallback = await toolsModule().backupTools(wrong);
  assert.equal(fallback.pbkdf2, undefined);
  assert.equal(fallback.gcm, undefined);
  const throwing = { ...nodeNative, aesGcm: async () => { throw new Error("no"); } };
  assert.equal((await toolsModule().backupTools(throwing)).gcm, undefined);
  assert.equal((await toolsModule().backupTools(null)).pbkdf2, undefined);
});

function flow({ create = async () => "content://doc/1", write = async () => 1, password = null } = {}) {
  const log = [];
  const kv = new Map();
  const native = {
    create: async (...a) => { log.push("create"); return create(...a); },
    write: async (...a) => { log.push("write"); return write(...a); },
    remove: async () => { log.push("remove"); return true; },
  };
  const mod = loadTs("service/backupFile.ts", {
    ...noble,
    "expo-document-picker": {},
    "expo-file-system": { Directory: class {}, File: class {}, Paths: {} },
    "react-native": { Platform: { OS: "android" } },
    "@/local": { exportRows: async () => { log.push("export"); return [
      { col: "single", id: "profile", value: { onboarded: false } },
      { col: "seq", id: "transactions", value: 0 },
    ]; } },
    "./backupNative": { backupNative: native },
    "./backupSchedule": {
      LAST_BACKUP: "flexable.lastBackup",
      backupPassword: async () => password,
      pickerCancelled: () => false,
    },
    "./backupTools": { backupTools: async () => ({ random: expoCrypto.getRandomBytesAsync, sha256: async d => new Uint8Array(crypto.createHash("sha256").update(d).digest()) }) },
    "./storage": { writeStorage: async (k, v) => { log.push("store:" + k); kv.set(k, v); } },
  });
  return { mod, log, kv };
}

test("the save screen opens first; backing out does no work and is not an error", async () => {
  const { mod, log } = flow({ create: async () => null });
  const stages = [];
  assert.equal(await mod.saveBackup("teongjang-backup-2026-12-20.tjl", s => stages.push(s)), null);
  assert.deepEqual(log, ["create"]);
  assert.deepEqual(stages, []);
});

test("a saved file updates the last backup time only after it was written and checked", async () => {
  const { mod, log, kv } = flow();
  const stages = [];
  const saved = await mod.saveBackup("teongjang-backup-2026-12-20.tjl", s => stages.push(s));
  assert.equal(saved.transactions, 0);
  assert.deepEqual(log, ["create", "export", "write", "store:flexable.lastBackup"]);
  assert.deepEqual(stages, ["prepare", "seal", "save"]);
  assert.ok(Number.isFinite(Date.parse(kv.get("flexable.lastBackup"))));
});

test("a failed write removes the half-made file and keeps the last backup time", async () => {
  const { mod, log, kv } = flow({ write: async () => { throw Object.assign(new Error("full"), { code: "ERR_BACKUP_NO_SPACE" }); } });
  await assert.rejects(mod.saveBackup("x.tjl", () => {}), e => e.code === "ERR_BACKUP_NO_SPACE");
  assert.deepEqual(log, ["create", "export", "write", "remove"]);
  assert.equal(kv.has("flexable.lastBackup"), false);
});

test("the file without a password starts with TJP1, with a password TJL3", async () => {
  for (const [password, head] of [[null, "TJP1"], ["password 0123456789", "TJL3"]]) {
    let bytes;
    const { mod } = flow({ password, write: async (_u, b) => { bytes = b; return b.length; } });
    await mod.saveBackup("x.tjl", () => {});
    assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), head);
  }
});
