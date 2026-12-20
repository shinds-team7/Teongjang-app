// 3.1: the app has no voice input or spoken replies (no speech libraries, no microphone permission).
// The OS keyboard's own dictation and accessibility readers are outside the app and unaffected.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("no speech libraries in package.json or the lockfile", () => {
  const pkg = JSON.parse(read("package.json"));
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of ["expo-speech", "expo-speech-recognition", "@react-native-voice/voice"])
    assert.equal(all[name], undefined, name);
  assert.doesNotMatch(read("package-lock.json"), /expo-speech/);
});

test("app.json has no speech plugin and keeps RECORD_AUDIO blocked", () => {
  const { expo } = JSON.parse(read("app.json"));
  const plugins = expo.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
  assert.ok(!plugins.some((p) => /speech|voice/i.test(p)), plugins.join(", "));
  assert.ok(expo.android.blockedPermissions.includes("android.permission.RECORD_AUDIO"));
  assert.ok(!(expo.android.permissions ?? []).some((p) => /RECORD_AUDIO/.test(p)));
});

test("no app source uses speech recognition, speech synthesis or the microphone", () => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|kt)$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(root, "src"));
  walk(path.join(root, "modules"));
  const banned = /expo-speech|ExpoSpeech|SpeechRecognizer|TextToSpeech|speechSynthesis|webkitSpeechRecognition|RECORD_AUDIO|getUserMedia/;
  const hits = files.filter((f) => banned.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
  assert.deepEqual(hits, []);
});

test("the iOS plugin keeps microphone and speech usage strings out", () => {
  const src = read("plugins/withIosLocalFeatures.js");
  assert.match(src, /delete mod\.modResults\.NSMicrophoneUsageDescription/);
  assert.match(src, /delete mod\.modResults\.NSSpeechRecognitionUsageDescription/);
});
