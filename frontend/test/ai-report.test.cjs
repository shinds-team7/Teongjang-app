// AI 답변 신고: the Vercel function (frontend/api/ai-report.ts) with a MOCKED Google token/Gmail endpoint, and the
// app's payload/sending rules (src/service/mate/report.ts). No real mail is sent.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(rel, extra = {}) {
  const source = fs.readFileSync(require.resolve(rel), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module, exports: module.exports, Buffer, Response, Request, Headers, URLSearchParams, TextEncoder,
    AbortController, setTimeout, clearTimeout, Date, process: { env: {} }, console, fetch: () => { throw new Error("no network"); },
    ...extra,
  };
  vm.runInNewContext(js, context);
  return module.exports;
}

const server = load("../api/ai-report.ts");
const client = load("../src/service/mate/report.ts");

const ENV = { GMAIL_CLIENT_ID: "cid", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "refresh" };
const QUESTION = "오늘 점심 12000원 썼어"; // never part of a report

function mockGoogle({ tokenStatus = 200, sendStatus = 200 } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === "https://oauth2.googleapis.com/token")
      return new Response(JSON.stringify(tokenStatus === 200 ? { access_token: "at" } : { error: "invalid_grant" }), { status: tokenStatus });
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
      return new Response(JSON.stringify({ id: "m1" }), { status: sendStatus });
    throw new Error(`unexpected ${url}`);
  };
  return { calls, fetch };
}

function setup(opts = {}) {
  const google = mockGoogle(opts);
  const logs = [];
  let now = Date.UTC(2026, 11, 21, 5, 3); // 14:03 KST
  const handle = server.createHandler({
    fetch: google.fetch,
    env: opts.env ?? ENV,
    now: () => now,
    log: (...a) => logs.push(a.join(" ")),
  });
  return { handle, google, logs, advance: (ms) => (now += ms) };
}

const req = (body, { ip = "203.0.113.7", method = "POST", type = "application/json" } = {}) =>
  new Request("https://example.test/api/ai-report", {
    method,
    headers: { "content-type": type, "x-forwarded-for": `${ip}, 10.0.0.1` },
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const base = { id: "AbCdEfGhIjKlMnOpQrStUvWx", reason: "WRONG", appVersion: "3.1.0" };

function decodeMail(call) {
  const raw = Buffer.from(JSON.parse(call.init.body).raw, "base64url").toString("utf8");
  const [head, body] = raw.split("\r\n\r\n");
  const subject = /Subject: =\?UTF-8\?B\?(.+)\?=/.exec(head)[1];
  return {
    head,
    subject: Buffer.from(subject, "base64").toString("utf8"),
    text: Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8"),
  };
}

test("a valid report becomes one mail to the fixed operator address", async () => {
  const { handle, google, logs } = setup();
  const res = await handle(req({ ...base, detail: "예산이 틀려요", answer: "오늘은 30,000원까지 쓸 수 있어요." }));
  assert.equal(res.status, 200);
  assert.equal(google.calls.length, 2);
  const tokenBody = new URLSearchParams(google.calls[0].init.body);
  assert.equal(tokenBody.get("grant_type"), "refresh_token");
  assert.equal(tokenBody.get("refresh_token"), "refresh");
  assert.equal(google.calls[1].init.headers.authorization, "Bearer at");
  const mail = decodeMail(google.calls[1]);
  assert.match(mail.head, /^To: ucmnuniverse@gmail\.com\r\n/);
  assert.equal(mail.head.match(/^To:/gm).length, 1);
  assert.equal(mail.subject, "[텅장관리 AI 신고] 잘못된 정보 · v3.1.0");
  assert.equal(
    mail.text,
    [
      "신고 접수 일시: 2026-12-21 14:03 (KST)",
      "앱 버전: 3.1.0",
      "신고 사유: 잘못된 정보",
      "추가 설명: 예산이 틀려요",
      "",
      "신고 대상 AI 답변:",
      "오늘은 30,000원까지 쓸 수 있어요.",
      "",
      "신고 번호: AbCdEfGhIjKlMnOpQrStUvWx",
    ].join("\n"),
  );
  assert.deepEqual(logs, []);
});

test("without the answer the mail says it was not sent", async () => {
  const { handle, google } = setup();
  assert.equal((await handle(req(base))).status, 200);
  const mail = decodeMail(google.calls[1]);
  assert.match(mail.text, /추가 설명: \(없음\)/);
  assert.match(mail.text, /신고 대상 AI 답변:\n\(사용자가 보내지 않음\)/);
});

test("extra fields (address, email, question, ledger, device ids, tone) are refused and nothing is sent", async () => {
  for (const extra of [{ to: "x@example.com" }, { email: "me@example.com" }, { question: QUESTION }, { ledger: [] }, { deviceId: "d" }, { adId: "a" }, { mate: "COACH" }]) {
    const { handle, google } = setup();
    const res = await handle(req({ ...base, ...extra }));
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.equal(google.calls.length, 0);
  }
});

test("bad values are refused: reason, id, version, long detail, links, control characters", async () => {
  const bad = [
    { ...base, reason: "SPAM" },
    { ...base, id: "short" },
    { ...base, appVersion: "3.1.0\r\nBcc: x@example.com" },
    { ...base, detail: "가".repeat(201) },
    { ...base, detail: "https://spam.example 보세요" },
    { ...base, answer: "www.example.com" },
    { ...base, detail: "줄\u0007바꿈" },
    { ...base, detail: 12 },
  ];
  for (const body of bad) {
    const { handle, google } = setup();
    assert.equal((await handle(req(body))).status, 400, JSON.stringify(body));
    assert.equal(google.calls.length, 0);
  }
  const { handle } = setup();
  assert.equal((await handle(req({ ...base, detail: "가".repeat(200) }))).status, 200);
});

test("size, method, content type and broken JSON", async () => {
  const { handle, google } = setup();
  assert.equal((await handle(req({ ...base, answer: "가".repeat(1500), detail: "나".repeat(200), pad: "x".repeat(4000) }))).status, 413);
  assert.equal((await handle(req(null, { method: "GET" }))).status, 405);
  assert.equal((await handle(req(base, { type: "text/plain" }))).status, 415);
  assert.equal((await handle(req("{not json"))).status, 400);
  assert.equal(google.calls.length, 0);
});

test("missing Gmail settings answer 503 without calling Google", async () => {
  const { handle, google, logs } = setup({ env: { GMAIL_CLIENT_ID: "cid" } });
  assert.equal((await handle(req(base))).status, 503);
  assert.equal(google.calls.length, 0);
  assert.deepEqual(logs, ["config"]);
});

test("a token or Gmail failure is not reported as success; the retry with the same id sends", async () => {
  {
    const { handle, google, logs } = setup({ tokenStatus: 400 });
    assert.equal((await handle(req({ ...base, detail: "비밀 메모" }))).status, 502);
    assert.equal(google.calls.length, 1);
    assert.deepEqual(logs, ["token 400"]);
  }
  const google = mockGoogle({ sendStatus: 500 });
  let fail = true;
  const logs = [];
  const handle = server.createHandler({
    fetch: async (url, init) => {
      if (url.includes("messages/send") && !fail) return new Response("{}", { status: 200 });
      return google.fetch(url, init);
    },
    env: ENV,
    now: () => Date.now(),
    log: (...a) => logs.push(a.join(" ")),
  });
  assert.equal((await handle(req(base))).status, 502);
  fail = false;
  assert.equal((await handle(req(base))).status, 200);
  // Logs carry only the stage and status, never the report.
  assert.deepEqual(logs, ["send 500"]);
});

test("the same report id is sent once (retry after a lost response)", async () => {
  const { handle, google, advance } = setup();
  assert.equal((await handle(req(base))).status, 200);
  assert.equal((await handle(req(base))).status, 200);
  assert.equal(google.calls.length, 2);
  advance(61 * 60 * 1000);
  assert.equal((await handle(req(base))).status, 200);
  assert.equal(google.calls.length, 4);
});

test("rate limits: 5 per IP and 30 per instance in 10 minutes", async () => {
  const { handle, advance } = setup();
  const id = (n) => `report-${String(n).padStart(12, "0")}`;
  for (let i = 0; i < 5; i++) assert.equal((await handle(req({ ...base, id: id(i) }))).status, 200);
  assert.equal((await handle(req({ ...base, id: id(5) }))).status, 429);
  assert.equal((await handle(req({ ...base, id: id(6) }, { ip: "198.51.100.1" }))).status, 200);
  advance(10 * 60 * 1000 + 1);
  assert.equal((await handle(req({ ...base, id: id(7) }))).status, 200);
  const many = setup();
  for (let i = 0; i < 30; i++) assert.equal((await many.handle(req({ ...base, id: id(100 + i) }, { ip: `192.0.2.${i}` }))).status, 200);
  assert.equal((await many.handle(req({ ...base, id: id(200) }, { ip: "192.0.2.250" }))).status, 429);
});

test("client and server agree on the reasons and limits", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(client.REPORT_REASONS.map((r) => [r.code, r.label]))), Object.entries(server.REASONS));
  assert.equal(client.DETAIL_MAX, server.LIMITS.detailChars);
  assert.equal(client.ANSWER_MAX, server.LIMITS.answerChars);
});

test("the app's payload: no answer unless chosen, trimmed detail, nothing else", () => {
  const input = { id: "AbCdEfGhIjKlMnOpQrStUvWx", reason: "OTHER", detail: "  설명  ", answer: "**오늘은** 1원", includeAnswer: false, appVersion: "3.1.0" };
  assert.deepEqual(JSON.parse(JSON.stringify(client.buildReport(input))), { id: input.id, reason: "OTHER", appVersion: "3.1.0", detail: "설명" });
  assert.deepEqual(JSON.parse(JSON.stringify(client.buildReport({ ...input, detail: " ", includeAnswer: true }))), {
    id: input.id, reason: "OTHER", appVersion: "3.1.0", answer: "오늘은 1원",
  });
  assert.equal(client.buildReport({ ...input, detail: "가".repeat(300) }).detail.length, 200);
  assert.match(client.newReportId(), /^[A-Za-z0-9]{24}$/);
  // Every payload the app builds is accepted by the server's validation.
  assert.ok(!("error" in server.parseReport(client.buildReport({ ...input, includeAnswer: true }))));
});

test("sending: success, rate limit, refusal, server failure, offline and timeout", async () => {
  const payload = { id: "AbCdEfGhIjKlMnOpQrStUvWx", reason: "WRONG", appVersion: "3.1.0" };
  const sent = [];
  await client.sendReport(payload, { url: "/api/ai-report", fetchImpl: async (url, init) => (sent.push([url, init]), new Response('{"ok":true}', { status: 200 })) });
  assert.equal(sent[0][0], "/api/ai-report");
  assert.deepEqual(JSON.parse(sent[0][1].body), payload);
  const kind = async (fetchImpl, timeoutMs) => {
    try {
      await client.sendReport(payload, { fetchImpl, timeoutMs });
      return "ok";
    } catch (e) {
      return e.kind;
    }
  };
  for (const body of ["", "<html>Not the API</html>", "{}", "{", '{"ok":false}']) {
    assert.equal(await kind(async () => new Response(body, { status: 200 })), "failed");
  }
  assert.equal(await kind(async () => new Response("{}", { status: 429 })), "rate");
  assert.equal(await kind(async () => new Response("{}", { status: 400 })), "rejected");
  assert.equal(await kind(async () => new Response("{}", { status: 502 })), "failed");
  assert.equal(await kind(async () => new Response("{}", { status: 503 })), "failed");
  assert.equal(await kind(async () => { throw new TypeError("Network request failed"); }), "offline");
  const hang = (_u, init) => new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  assert.equal(await kind(hang, 20), "offline");
  assert.equal(client.REPORT_URL, "https://project2-flex-sh.vercel.app/api/ai-report");
});
