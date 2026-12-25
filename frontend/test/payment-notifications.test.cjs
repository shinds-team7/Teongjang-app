const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const ts = require("typescript");
const cache = {};
function load(file) {
  file = path.resolve(__dirname, "../src/service", file);
  if (cache[file]) return cache[file];
  const exports = {};
  cache[file] = exports;
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      Date,
      require: (name) => load(path.resolve(path.dirname(file), name + ".ts")),
    },
  );
  return exports;
}
const { parseShinhanNotice } = load("paymentNotifications/parse.ts");
const { importPaymentNotices, paymentIdempotencyKey, rejectionReason } = load(
  "paymentNotifications/process.ts",
);

test("the idempotency key for a native SHA-256 id fits the server limit of 64 characters", () => {
  const id = "a".repeat(64);
  const key = paymentIdempotencyKey(id);
  assert.ok(key.length <= 64, `key is ${key.length} characters`);
  assert.equal(key, id);
});
const notice = (
  body = "가*나님\n1,200원 일시불\n10/29 10:00\n가상커피\n누적 50,000원",
) => ({
  id: "a".repeat(64),
  title: "신한카드 승인",
  body,
  postedAt: Date.parse("2026-10-29T10:00:10+09:00"),
  prepared: "",
});
const plain = (value) => JSON.parse(JSON.stringify(value));

// Transcribed layout from the user's collapsed/expanded SOL Pay screenshots.
// Customer, card suffix and merchant are synthetic; no screenshot is committed.
const expandedNotice = () => ({
  ...notice(),
  title: "[신한카드]",
  body: "[신한체크승인] 가*나(0000)\n- 승인일시: 10/29 12:36\n- 승인금액: 9,000원\n- 가맹점명: 가상식당\n[신한카드 1544-7000]",
  postedAt: Date.parse("2026-10-29T12:36:10+09:00"),
});

test("expanded SOL Pay screenshot layout reads labelled debit approval without customer, card or footer", () => {
  assert.deepEqual(plain(parseShinhanNotice(expandedNotice())), {
    approval: {
      title: "가상식당",
      amount: 9000,
      occurredAt: "2026-10-29T12:36:00+09:00",
    },
  });
});

test("collapsed preview, missing fields, duplicate labels, cancellation and foreign payment need review", () => {
  const n = expandedNotice();
  for (const body of [
    "[신한체크승인] 가*나(0000)\n- 승인일시: 10/29 12:36...",
    n.body.replace("- 승인금액: 9,000원\n", ""),
    n.body.replace("- 가맹점명: 가상식당\n", ""),
    n.body.replace("- 가맹점명: 가상식당", "- 가맹점명:"),
    n.body + "\n- 승인금액: 1,000원",
    n.body + "\n- 가맹점명: 다른가상매장",
    n.body.replace("신한체크승인", "신한체크승인취소"),
    n.body.replace("9,000원", "USD 9.00"),
  ]) {
    assert.equal(parseShinhanNotice({ ...n, body }).approval, undefined, body);
  }
});

test("Shinhan domestic approval: amount/date/merchant are explicit; customer/card data never becomes the transaction", () => {
  assert.deepEqual(plain(parseShinhanNotice(notice())), {
    approval: {
      title: "가상커피",
      amount: 1200,
      occurredAt: "2026-10-29T10:00:00+09:00",
    },
  });
  const explicit = notice(
    "가*나님\n승인금액: 1,200원\n10/29 10:00\n가맹점: 가상커피\n누적 50,000원",
  );
  assert.equal(parseShinhanNotice(explicit).approval.title, "가상커피");
});

test("cancellation, foreign currency, OTP, missing/ambiguous amounts and invalid dates never auto-save", () => {
  for (const body of [
    notice().body + "\n승인취소",
    notice().body + "\n해외 USD",
    notice().body + "\n인증번호 123456",
    notice().body.replace("1,200원 일시불", "누적 1,200원"),
    notice().body.replace("1,200원", "1,2000원"),
    notice().body + "\n2,000원",
    notice().body.replace("10/29", "02/30"),
    notice().body.replace("10:00", "25:00"),
    notice().body.replace("10/29", "10/10"),
    notice().body.replace("가상커피", "가상커피\n추가 안내"),
  ])
    assert.equal(parseShinhanNotice(notice(body)).approval, undefined, body);
  assert.equal(
    parseShinhanNotice({ ...notice(), title: "승인 안내" }).approval,
    undefined,
  );
});

test("a January notification can refer to a December payment, but never a future or unrelated date", () => {
  const n = {
    ...notice("1,200원\n12/31 23:59\n가상매장"),
    postedAt: Date.parse("2027-01-01T00:00:10+09:00"),
  };
  assert.equal(
    parseShinhanNotice(n).approval.occurredAt,
    "2026-12-31T23:59:00+09:00",
  );
});

function environment() {
  const calls = [];
  let active = true;
  let fail = false;
  let existing = [];
  const prepared = new Map();
  const rejected = new Map();
  const deps = {
    current: () => active,
    category: async () => 7,
    existing: async () => existing,
    prepare: async (id, body) => {
      calls.push("prepare");
      prepared.set(id, plain(body));
      return body;
    },
    save: async (id, body) => {
      calls.push(["save", id, plain(body)]);
      if (typeof fail === "function") return fail(id);
      if (fail) throw Error("response lost");
    },
    acknowledge: async (id) => calls.push(["ack", id]),
    rejected,
  };
  return {
    calls,
    deps,
    prepared,
    set active(v) {
      active = v;
    },
    set fail(v) {
      fail = v;
    },
    set existing(v) {
      existing = v;
    },
  };
}

test("screenshot-format approval imports only transaction fields; collapsed preview never sends", async () => {
  const e = environment();
  const result = await importPaymentNotices([expandedNotice()], e.deps);
  assert.equal(result.saved, 1);
  assert.deepEqual(e.calls.find((call) => call[0] === "save")[2], {
    type: "EXPENSE",
    title: "가상식당",
    amount: 9000,
    categoryId: 7,
    occurredAt: "2026-10-29T12:36:00+09:00",
    memo: "신한카드 결제 알림에서 자동 기록",
  });
  const collapsed = environment();
  const pending = await importPaymentNotices(
    [
      {
        ...expandedNotice(),
        body: "[신한체크승인] 가*나(0000)\n- 승인일시: 10/29 12:36...",
      },
    ],
    collapsed.deps,
  );
  assert.equal(pending.saved, 0);
  assert.equal(pending.problems.length, 1);
  assert.equal(collapsed.calls.length, 0);
});

test("ad notices are dropped from the queue without a problem entry or any request", async () => {
  const e = environment();
  const ads = [
    {
      ...notice(),
      id: "ad1",
      packageName: "com.kbcard.cxh.appcard",
      title: "(광고)[KB국민카드] 올영 결제 꿀팁",
      body: "(광고)[KB국민카드]올영 가기 전에 잠시만요\n할인 기간에도 바로할인 5%는 챙기셔야죠\n수신거부:설정> 알림설정",
    },
    {
      ...notice(),
      id: "ad2",
      packageName: "com.kbcard.cxh.appcard",
      title: "[KB국민카드] 이벤트",
      body: " (광고) 체크카드 더 이용하고 선물 받기",
    },
    {
      ...notice(),
      id: "ad3",
      packageName: "com.kbcard.cxh.appcard",
      title: "[광고] KB Pay 이벤트",
      body: "체크카드 결제 혜택을 확인하세요",
    },
  ];
  const result = await importPaymentNotices(ads, e.deps);
  assert.equal(result.saved, 0);
  assert.equal(result.problems.length, 0);
  assert.deepEqual(e.calls, [
    ["ack", "ad1"],
    ["ack", "ad2"],
    ["ack", "ad3"],
  ]);
  // "광고"가 가운데에 있는 승인 알림은 광고로 보지 않는다
  const approval = environment();
  const ok = await importPaymentNotices(
    [{ ...notice(), body: notice().body.replace("가상커피", "광고대행사") }],
    approval.deps,
  );
  assert.equal(ok.saved, 1);
});

test("unrecognized notices with mismatched ad brackets stay queued for review", async () => {
  for (const marker of ["(광고]", "[광고)"]) {
    const e = environment();
    const n = { ...notice(), title: marker + " 결제 안내", body: "결제 안내" };
    const result = await importPaymentNotices([n], e.deps);
    assert.deepEqual(e.calls, [], marker);
    assert.equal(result.problems.length, 1, marker);
    assert.equal(result.problems[0].id, n.id);
  }
});

test("automatic import persists the exact request before sending and acknowledges only after success", async () => {
  const e = environment();
  const result = await importPaymentNotices([notice()], e.deps);
  assert.equal(result.saved, 1);
  assert.equal(e.calls[0], "prepare");
  assert.equal(e.calls[1][0], "save");
  assert.equal(e.calls[2][0], "ack");
  assert.equal(e.calls[1][2].categoryId, 7);
  assert.equal(JSON.stringify(e.calls).includes("가*나"), false);
});

test("lost responses reuse the saved body and identity, without mistaking the accepted transaction for a duplicate", async () => {
  const e = environment();
  e.fail = true;
  await assert.rejects(importPaymentNotices([notice()], e.deps));
  assert.equal(
    e.calls.some((c) => c[0] === "ack"),
    false,
  );
  const body = e.prepared.get(notice().id);
  e.existing = [{ ...body }];
  e.fail = false;
  e.deps.category = async () => {
    throw Error("must keep original category");
  };
  await importPaymentNotices(
    [{ ...notice(), prepared: JSON.stringify(body) }],
    e.deps,
  );
  const saves = e.calls.filter((c) => c[0] === "save");
  assert.deepEqual(saves[0], saves[1]);
  assert.equal(e.calls.at(-1)[0], "ack");
});

test("possible manual/screenshot duplicate or two identical purchases in one minute need confirmation", async () => {
  const e = environment();
  e.existing = [
    {
      type: "EXPENSE",
      amount: 1200,
      title: "가상 커피",
      occurredAt: "2026-10-29T10:00:30+09:00",
    },
  ];
  const result = await importPaymentNotices([notice()], e.deps);
  assert.equal(result.saved, 0);
  assert.equal(result.problems.length, 1);
  assert.equal(e.calls.length, 0);
});

test("account change during lookup cannot prepare, save or acknowledge the previous user's notification", async () => {
  const e = environment();
  e.deps.existing = async () => {
    e.active = false;
    return [];
  };
  await importPaymentNotices([notice()], e.deps);
  assert.equal(e.calls.length, 0);
});

test("unclear/cancelled notices remain pending, and missing default category never picks a random category", async () => {
  const e = environment();
  e.deps.category = async () => null;
  const result = await importPaymentNotices(
    [notice(), notice(notice().body + "\n취소")],
    e.deps,
  );
  assert.equal(result.problems.length, 2);
  assert.equal(e.calls.length, 0);
});

function nativeAdapter() {
  const calls = [];
  const native = {
    clear: async () => {
      calls.push("clear");
    },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        path.resolve(
          __dirname,
          "../src/service/paymentNotifications/native.ts",
        ),
        "utf8",
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
    { exports, require: () => ({ requireOptionalNativeModule: () => native }) },
  );
  return { ...exports, calls };
}

test("logout cleanup follows an in-flight consent change, so a late native response cannot re-enable collection", async () => {
  const bridge = nativeAdapter();
  let finish;
  const consent = bridge.mutatePaymentCollection(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await new Promise(setImmediate);
  const logout = bridge.clearPaymentNotifications();
  await new Promise(setImmediate);
  assert.deepEqual(bridge.calls, []);
  finish();
  await consent;
  await logout;
  assert.deepEqual(bridge.calls, ["clear"]);
});

test("queued work rechecks its session before it can touch native storage, including after a failed operation", async () => {
  const bridge = nativeAdapter();
  let active = true;
  const stale = bridge.mutatePaymentCollection(
    async () => {
      throw Error("must not execute");
    },
    () => active,
  );
  active = false;
  await assert.rejects(stale, /계정/);
  await bridge.clearPaymentNotifications();
  assert.deepEqual(bridge.calls, ["clear"]);
});

test("disabling collection after request preparation prevents sending it or acknowledging an unsaved item", async () => {
  const e = environment();
  e.deps.prepare = async (id, body) => {
    e.active = false;
    return body;
  };
  await importPaymentNotices([notice()], e.deps);
  assert.equal(e.calls.length, 0);
});

function settingsScreen(platform = "android", present = true) {
  const slots = [];
  const calls = [];
  let cursor = 0;
  const data = {
    owner: "42",
    status: {
      enabled: false,
      allowed: false,
      connected: false,
      pending: 0,
      dropped: 0,
    },
    problems: [],
    saved: 0,
    busy: false,
  };
  const element = (type, props) => ({ type, props });
  let onAppState;
  const modules = {
    "react/jsx-runtime": { jsx: element, jsxs: element },
    react: {
      useCallback(fn) {
        return fn;
      },
      useRef(value) {
        const i = cursor++;
        return (slots[i] ??= { current: value });
      },
      useEffect(fn) {
        fn();
      },
      useState(initial) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = initial;
        return [
          slots[i],
          (v) => {
            slots[i] = typeof v === "function" ? v(slots[i]) : v;
          },
        ];
      },
    },
    "expo-router": { router: { push() {} } },
    "react-native": {
      Platform: { OS: platform },
      AppState: {
        addEventListener(_, fn) {
          onAppState = fn;
          return { remove() {} };
        },
      },
      View: "View",
      Pressable: "Pressable",
      Share: { share: async () => {} },
    },
    "@/components/ui": {
      Button: "Button",
      Card: "Card",
      Row: "Row",
      Screen: "Screen",
      SwitchMark: "SwitchMark",
      T: "T",
    },
    "@/components/SubHeader": { SubHeader: "SubHeader" },
    "@expo/vector-icons/Ionicons": { default: "Ionicons" },
    "@/theme": { colors: { brand: "#0046FF", textSub: "#555", warn: "#B95E00", positive: "#0B8A5B" } },
    "./Session": { useSession: () => ({ user: { id: 42 } }) },
    "./ui": { ErrorNotice: "ErrorNotice" },
    "./api/client": { sessionGeneration: () => 1 },
    "./paymentNotifications/HistoryPicker": { HistoryPicker: () => null },
    "./paymentNotifications/mask": { maskedNoticeJson: () => "{}" },
    "./paymentNotifications/sources": load("paymentNotifications/sources.ts"),
    "./paymentNotifications/cards": load("paymentNotifications/cards.ts"),
    "./paymentNotifications/native": {
      paymentNative: present
        ? {
            status: async () => data.status,
            configure: async (...args) => calls.push(args),
            prepare: async (...args) => calls.push(args),
            openSettings: async () => calls.push("settings"),
          }
        : null,
      mutatePaymentCollection: (fn, current) => {
        assert.equal(current(), true);
        return fn();
      },
    },
    "./paymentNotifications/usePaymentImport": {
      usePaymentImportState: () => data,
      refreshPaymentImport() {},
      interruptPaymentImport() {},
    },
  };
  Object.assign(modules, {
    "./native": modules["./paymentNotifications/native"],
    "./usePaymentImport": modules["./paymentNotifications/usePaymentImport"],
    "../api/client": modules["./api/client"],
    "../Session": modules["./Session"],
    "../storage": {},
  });
  function component(file) {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(
        fs.readFileSync(
          path.resolve(__dirname, "../src/service", file),
          "utf8",
        ),
        {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
          },
        },
      ).outputText,
      {
        exports,
        Date,
        require: (name) => {
          assert.ok(name in modules, name);
          return modules[name];
        },
      },
    );
    return exports;
  }
  const setup = component("paymentNotifications/PaymentSetup.tsx");
  modules["./paymentNotifications/PaymentSetup"] = setup;
  const screen = component("PaymentNotificationsScreen.tsx");
  function render(consent = false) {
    cursor = 0;
    const nodes = [];
    function walk(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      nodes.push(node);
      walk(node.props?.children);
    }
    walk(
      consent
        ? setup.PaymentSetup({ owner: "42", onClose() {} })
        : screen.PaymentNotificationsScreen(),
    );
    return nodes;
  }
  return { data, calls, render, resume: () => onAppState("active") };
}

test("a labelled ad in the old queue is discarded without saving or blocking a genuine payment", async () => {
  const e = environment();
  const ad = { ...notice(), id: "ad", title: "（광고） 결제 혜택" };
  const result = await importPaymentNotices([ad, notice()], e.deps);
  assert.deepEqual(e.calls[0], ["ack", "ad"]);
  assert.equal(result.saved, 1);
  assert.equal(result.problems.length, 0);
});

test("pending approvals share one date lookup per pass and fetch fresh data on refresh", async () => {
  const e = environment();
  e.deps.review = true;
  let reads = 0;
  e.deps.existing = async () => { reads++; return []; };
  const batch = Array.from({ length: 100 }, (_, i) => ({ ...notice(), id: String(i) }));
  for (let pass = 1; pass <= 2; pass++) {
    const { problems } = await importPaymentNotices(batch, e.deps);
    assert.equal(reads, pass);
    assert.equal(problems.length, 100);
    assert.equal(problems.filter(p => p.draft).length, 1);
  }
});

test("bulk approval only prepares checked drafts, never duplicate candidates", async () => {
  const s = settingsScreen();
  s.data.status.enabled = true;
  const draft = { amount: 5000, title: "카페" };
  s.data.problems = [{ id: "a", draft }, { id: "b", draft },
    { id: "c", duplicate: { original: draft, draft } }].map(x => ({ ...x, postedAt: Date.now() }));
  const button = label => s.render().find(node => node.props?.label === label).props;
  button("전체 선택").onPress();
  await button("선택한 2건 기록하기").onPress();
  assert.deepEqual(s.calls.map(args => args[1]), ["a", "b"]);
});

test("turning collection off with queued notices deletes them only from the explicit button, never from repeated switch taps", async () => {
  const s = settingsScreen();
  Object.assign(s.data.status, { enabled: true, allowed: true, connected: true, pending: 2 });
  const node = label => s.render().find(n => n.props?.label === label)?.props;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 3; i++) { node("결제 알림 자동 기록").onPress(); await settle(); }
  assert.deepEqual(s.calls, []);
  node("취소").onPress();
  assert.equal(node("끄고 대기 알림 지우기"), undefined);
  node("결제 알림 자동 기록").onPress();
  await node("끄고 대기 알림 지우기").onPress();
  assert.deepEqual(s.calls, [["42", false]]);
});

test("with nothing queued the switch turns collection off directly", async () => {
  const s = settingsScreen();
  Object.assign(s.data.status, { enabled: true, allowed: true, connected: true, pending: 0 });
  s.render().find(n => n.props?.label === "결제 알림 자동 기록").props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.calls, [["42", false]]);
});

test("expandable rows show up/down arrows and report their expanded state", () => {
  const s = settingsScreen();
  const row = () => s.render().find(n => n.props?.label === "지원 카드·앱").props;
  assert.equal(row().accessibilityState.expanded, false);
  assert.equal(row().right.props.name, "chevron-down");
  row().onPress();
  assert.equal(row().accessibilityState.expanded, true);
  assert.equal(row().right.props.name, "chevron-up");
});

test("partial cancellation suggests only matching expenses without writes", async () => {
  const e = environment();
  const n = notice("부분취소 2,000원 가상카페");
  const row = { id: 1, type: "EXPENSE", title: "가상카페", amount: 4500,
    occurredAt: new Date(n.postedAt - 60000).toISOString() };
  e.deps.recentExpenses = async () => [row, { ...row, amount: 100 }, { ...row, type: "INCOME" }];
  const result = await importPaymentNotices([n], e.deps);
  assert.deepEqual(plain(result.problems[0].refund), { amount: 2000, matches: [row] });
  assert.deepEqual(e.calls, []);
});

test("a system grant alone never enables collection", async () => {
  const screen = settingsScreen();
  screen.data.status.allowed = true;
  const consent = screen
    .render(true)
    .find((node) => node.props?.label === "동의하고 자동 기록 켜기");
  screen.resume();
  assert.deepEqual(screen.calls, []);
  consent.props.onPress();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(screen.calls, [["42", true]]);
});

test("consent opens Android settings and enables collection only after returning with a grant", async () => {
  for (const granted of [false, true]) {
    const screen = settingsScreen();
    const consent = screen
      .render(true)
      .find((node) => node.props?.label === "동의하고 자동 기록 켜기");
    consent.props.onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(screen.calls, ["settings"]);
    screen.data.status.allowed = granted;
    screen.resume();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      screen.calls,
      granted ? ["settings", ["42", true]] : ["settings"],
    );
  }
});

test("web or an older Android build without the native collector never offers collection permission or enable controls", () => {
  for (const screen of [
    settingsScreen("web"),
    settingsScreen("android", false),
  ]) {
    const nodes = screen.render();
    const labels = nodes.map((node) => node.props?.label);
    assert.equal(labels.includes("자동 기록 설정하기"), false);
    assert.equal(labels.includes("권한 설정하기"), false);
    // the switch is shown but cannot be turned on
    const toggle = nodes.find((node) => node.props?.label === "결제 알림 자동 기록");
    assert.equal(toggle?.props.disabled, true);
    assert.equal(screen.calls.length, 0);
  }
});

const apiError = (code, message) => Object.assign(Error(message), { code });

test("a notice the server rejects becomes a review item without blocking later notices or being resent this session", async () => {
  const e = environment();
  const first = { ...notice(), id: "b".repeat(64) };
  const second = notice();
  e.fail = (id) => {
    if (id === first.id)
      throw apiError("VALIDATION_FAILED", "카테고리를 다시 골라 주세요");
  };
  const result = await importPaymentNotices([first, second], e.deps);
  assert.equal(result.saved, 1);
  assert.deepEqual(plain(result.problems), [
    {
      id: first.id,
      postedAt: first.postedAt,
      reason: "자동 기록하지 못했어요(카테고리를 다시 골라 주세요)",
    },
  ]);
  assert.deepEqual(
    e.calls.filter((c) => c[0] === "ack").map((c) => c[1]),
    [second.id],
  );
  const saves = () => e.calls.filter((c) => c[0] === "save").length;
  const before = saves();
  const again = await importPaymentNotices(
    [{ ...first, prepared: JSON.stringify(e.prepared.get(first.id)) }],
    e.deps,
  );
  assert.equal(saves(), before);
  assert.equal(again.problems.length, 1);
});

test("network, server, rate-limit and session failures still stop the run and keep the notice for retry", async () => {
  for (const error of [
    Error("Network request failed"),
    apiError("INTERNAL_ERROR", "일시적인 오류"),
    apiError("TOO_MANY_ATTEMPTS", "잠시 후"),
    apiError("UNAUTHORIZED", "다시 로그인해 주세요"),
  ]) {
    assert.equal(rejectionReason(error), undefined, error.message);
    const e = environment();
    e.fail = () => {
      throw error;
    };
    await assert.rejects(importPaymentNotices([notice()], e.deps));
    assert.equal(e.deps.rejected.size, 0);
    assert.equal(
      e.calls.some((c) => c[0] === "ack"),
      false,
    );
  }
});

test("auto-record picks the category guessed from the merchant, else the default 기타, never a random one", () => {
  const { pickExpenseCategory } = load("paymentNotifications/process.ts");
  const categories = [
    { id: 1, name: "식비", isDefault: true },
    { id: 3, name: "생활", isDefault: true },
    { id: 9, name: "건강", isDefault: false },
    { id: 12, name: "기타", isDefault: true },
  ];
  assert.equal(pickExpenseCategory(categories, "GS25 연남한양점"), 3);
  assert.equal(pickExpenseCategory(categories, "임인학치과의원"), 9);
  // 추정한 이름(여가)이 내 목록에 없으면 기타
  assert.equal(pickExpenseCategory(categories, "짱오락실강남"), 12);
  assert.equal(pickExpenseCategory(categories, "처음 보는 가게"), 12);
  assert.equal(
    pickExpenseCategory(
      [{ id: 1, name: "식비", isDefault: true }],
      "처음 보는 가게",
    ),
    null,
  );
});

test("review mode waits for confirmation and replays a confirmed draft once", async () => {
  const e = environment();
  e.deps.review = true;
  const n = { ...notice(), packageName: "com.google.android.apps.messaging",
    postedAt: Date.parse("2026-12-15T12:31:00+09:00"),
    body: "신한카드승인\n12/15 12:30\n5,000원\n가상카페" };
  const pending = await importPaymentNotices([n], e.deps);
  assert.equal(pending.saved, 0);
  assert.equal(pending.problems[0].draft.amount, 5000);
  const prepared = JSON.stringify(pending.problems[0].draft);
  assert.equal((await importPaymentNotices([{ ...n, prepared }], e.deps)).saved, 1);
});

test("SMS and card push in the same review batch cannot both be approved", async () => {
  const e = environment();
  e.deps.review = true;
  const n = { ...notice(), packageName: "com.google.android.apps.messaging",
    postedAt: Date.parse("2026-12-15T12:31:00+09:00"),
    body: "삼성카드승인\n12/15 12:30\n5,000원\n가상카페" };
  const push = { ...n, id: "b".repeat(64), packageName: "kr.co.samsungcard.mpocket",
    title: "", body: n.body.replace("12:30", "12:31").replace("가상카페","가상 카페") };
  for (const pair of [[n,push],[push,n]]) {
    const result = await importPaymentNotices(pair, e.deps);
    assert.equal(result.problems.filter(p => p.draft).length, 1);
    assert.match(result.problems[1].reason, /중복/);
    assert.equal(e.calls.length, 0);
  }
});

test("a confirmed payment blocks automatic or bulk approval of its earlier SMS across midnight", async () => {
  const sms = { ...notice(), packageName: "com.google.android.apps.messaging",
    postedAt: Date.parse("2026-12-16T00:00:00+09:00"),
    body: "삼성카드승인\n12/15 23:59\n5,000원\n가상카페" };
  const push = { ...sms, id: "b".repeat(64), packageName: "kr.co.samsungcard.mpocket",
    title: "", body: "삼성카드승인\n12/16 00:00\n5,000원\n결제대행사" };
  const review = environment();
  review.deps.review = true;
  const pending = await importPaymentNotices([push], review.deps);
  const confirmed = { ...push, prepared: JSON.stringify(pending.problems[0].draft) };
  for (const pair of [[sms, confirmed], [confirmed, sms]]) {
    for (const mode of [false, true]) {
      const e = environment();
      e.deps.review = mode;
      const result = await importPaymentNotices(pair, e.deps);
      assert.equal(result.saved, 1);
      assert.equal(result.problems.length, 1);
      assert.equal(result.problems[0].id, sms.id);
      assert.ok(result.problems[0].duplicate);
      assert.equal(result.problems[0].draft, undefined);
      assert.deepEqual(e.calls.filter(c => c[0] === "ack"), [["ack", push.id]]);
    }
  }
});

test("optional wallet sources always require review, never import transfers or show raw notices", async () => {
  for (const packageName of Object.keys(load("paymentNotifications/sources.ts").WALLETS)) {
    const e = environment();
    const n = { ...notice(), packageName, title: "결제 완료", body: "가상카페에서 5,200원 결제" };
    const review = await importPaymentNotices([n], e.deps);
    assert.equal(review.problems[0].draft.amount, 5200);
    for (const extra of ["이체", "송금", "충전", "인증", "입금", "잔액 1,000원", "취소"]) {
      const { problems } = await importPaymentNotices([{ ...n, body: n.body + extra }], e.deps);
      assert.equal(problems[0].draft, undefined);
      assert.equal(problems[0].notice, undefined);
    }
    assert.deepEqual(e.calls, []);
  }
});

test("one-line entry separates expenses and plans, including month boundaries", () => {
  const { quickEntry } = load("quickEntry.ts");
  const parse = text => plain(quickEntry(text, "2027-01-01"));
  assert.deepEqual(parse("어제 택시 8500"), {
    date: "2026-12-31", title: "택시", amount: 8500, category: "교통", planned: false,
  });
  assert.equal(parse("점심 12,000원").category, "식비");
  assert.equal(parse("편의점 1.2만").amount, 12000);
  assert.equal(parse("토요일 약속 3만원").date, "2027-01-02");
  assert.equal(parse("내일 점심 15000").planned, true);
  for (const bad of ["점심 0","택시 1,00","카페 2.3원","커피 5000 3000","점심 1000000000000"]) {
    assert.equal(quickEntry(bad, "2027-01-01"), undefined);
  }
});

test("report comparison uses equal days over leap years and year boundaries", () => {
  const { reportRange } = load("periodReport.ts");
  assert.deepEqual(plain(reportRange("2024-03-01","2024-03-03")), {
    start:"2024-03-01", end:"2024-03-03", previousStart:"2024-02-27", previousEnd:"2024-02-29"
  });
  assert.equal(reportRange("2027-01-01","2027-01-01").previousStart, "2026-12-31");
  assert.equal(reportRange("2027-01-02","2027-01-01"), undefined);
});

test("monthly report compares with the same days of last month, clamped to its last day", () => {
  const { monthReportRange } = load("periodReport.ts");
  assert.deepEqual(plain(monthReportRange("2026-12-16")), {
    start:"2026-12-01", end:"2026-12-16", previousStart:"2026-11-01", previousEnd:"2026-11-16"
  });
  assert.equal(monthReportRange("2027-03-31").previousEnd, "2027-02-28");
  assert.equal(monthReportRange("2024-03-30").previousEnd, "2024-02-29");
  assert.equal(monthReportRange("2027-01-05").previousStart, "2026-12-01");
});

test("ledger CSV round-trips quoted Korean, formulas, and flags duplicate rows", () => {
  const { importLedger, exportLedger } = load("ledgerCsv.ts");
  const tx = { title: '=SUM(1,2)"한글"', category: {name: "기타"}, type: "EXPENSE",
    occurredAt: "2026-12-14T16:00:00Z", amount: 9800 };
  const csv = exportLedger([tx,tx]);
  assert.ok(csv.includes("\u0027=SUM"));
  const rows = importLedger(csv, "2026-12-15").items;
  assert.equal(rows[0].date, "2026-12-15");
  assert.equal(rows[0].title, tx.title);
  assert.equal(rows[0].categoryName, "기타");
  assert.equal(rows[1].review.length, 1);
  assert.throws(() => importLedger(csv, "2026-12-14"));
  // One bad amount skips only that row (line 2), the other still imports.
  const partial = importLedger(csv.replace("9800","-5"), "2026-12-15");
  assert.equal(partial.items.length, 1);
  assert.equal(partial.skipped[0].line, 2);
  assert.throws(() => importLedger(csv.replaceAll("9800","-5"), "2026-12-15"));
  assert.throws(() => importLedger(csv.slice(0,-1), "2026-12-15"));
});


test("a later card push checks a saved SMS even when merchant labels differ", async () => {
  const e = environment();
  const sms = { ...notice(), packageName: "com.google.android.apps.messaging",
    postedAt: Date.parse("2026-12-15T12:31:00+09:00"),
    body: "삼성카드승인\n12/15 12:30\n5,000원\n가상카페" };
  assert.equal((await importPaymentNotices([sms], e.deps)).saved, 1);
  e.existing = [e.calls.find(c => c[0] === "save")[2]];
  const push = { ...sms, id: "b".repeat(64), packageName: "kr.co.samsungcard.mpocket",
    title: "", body: sms.body.replace("12:30", "12:31").replace("가상카페", "결제대행사") };
  const result = await importPaymentNotices([push], e.deps);
  assert.equal(result.saved, 0);
  assert.ok(result.problems[0].duplicate);
  assert.equal((await importPaymentNotices([{ ...push, body: push.body.replace("12:31", "12:34"),
    postedAt: sms.postedAt + 240000 }], e.deps)).saved, 1);
});

test("shared approval SMS flags an existing expense from a push, a manual entry or an earlier share, but not other payments", () => {
  const { similarExpense, sharedLookupRange } = load("paymentNotifications/sharedDuplicate.ts");
  const draft = { amount: 5500, title: "스타벅스강남점", occurredAt: "2026-12-17T05:32:00Z" }; // 14:32 KST
  const tx = (id, over) => ({ id, type: "EXPENSE", amount: 5500, title: "다른가게", occurredAt: "2026-12-17T01:00:00Z", ...over });
  // 카드 앱 알림 자동 기록: 제목이 달라도 2분 차이면 같은 결제로 본다
  assert.equal(similarExpense([tx(1, { title: "STARBUCKS", occurredAt: "2026-12-17T05:30:30Z" })], draft)?.id, 1);
  // 직접 입력: 시각은 다르지만 같은 날 같은 가맹점
  assert.equal(similarExpense([tx(2, { title: "스타벅스 강남점", occurredAt: "2026-12-17T09:00:00Z" })], draft)?.id, 2);
  // 같은 금액이지만 다른 가게·다른 시각, 수입, 다른 금액, 다른 날 같은 가게는 아니다
  assert.equal(similarExpense([
    tx(3),
    tx(4, { type: "INCOME", occurredAt: draft.occurredAt }),
    tx(5, { amount: 5600, occurredAt: draft.occurredAt }),
    tx(6, { title: "스타벅스강남점", occurredAt: "2026-12-16T05:32:00Z" }),
  ], draft), undefined);
  // 3분 안쪽이 같은 날 같은 가게보다 먼저
  assert.equal(similarExpense([tx(7, { title: "스타벅스강남점", occurredAt: "2026-12-17T00:10:00Z" }),
    tx(8, { occurredAt: "2026-12-17T05:33:00Z" })], draft)?.id, 8);
  // 한국 자정 직전 결제는 다음 날 알림까지 함께 불러온다
  assert.deepEqual({ ...sharedLookupRange("2026-12-17T14:59:00Z") }, { from: "2026-12-17", to: "2026-12-18" });
  assert.deepEqual({ ...sharedLookupRange("2026-12-17T05:32:00Z") }, { from: "2026-12-17", to: "2026-12-17" });
});
