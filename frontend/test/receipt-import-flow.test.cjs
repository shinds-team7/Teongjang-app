// Exercises the actual review screen with deferred resource and save results.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function reviewScreen() {
  let generation = 1;
  const slots = [];
  let cursor = 0;
  let nextId = 0;
  let navigated = false;
  let rowUpdates = 0;
  const requests = [];
  const existing = {
    loading: true,
    data: undefined,
    error: undefined,
    retry() {},
  };
  const element = (type, props) => ({ type, props });
  const candidate = {
    date: "2026-10-26",
    title: "CU",
    amount: 6800,
    type: "EXPENSE",
    balance: null,
    ownTransfer: false,
    refund: false,
    review: [],
  };
  const pending = [candidate];
  const categories = {
    loading: false,
    error: undefined,
    retry() {},
    data: [{ id: 1, name: "기타", icon: "cart", color: "#000" }],
  };
  const modules = {
    "react/jsx-runtime": { jsx: element, jsxs: element },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots))
          slots[index] = typeof initial === "function" ? initial() : initial;
        return [
          slots[index],
          (value) => {
            assert.equal(navigated, false, "state changed after navigation");
            if (index === 1) rowUpdates++;
            slots[index] =
              typeof value === "function" ? value(slots[index]) : value;
          },
        ];
      },
      useRef(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = { current: initial };
        return slots[index];
      },
      useMemo: (fn) => fn(),
    },
    "react-native": {
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      View: "View",
    },
    "@expo/vector-icons/Ionicons": { default: "Icon", __esModule: true },
    "expo-crypto": { randomUUID: () => String(++nextId) },
    "@/components/ui": {
      Button: "Button",
      Card: "Card",
      ConfirmModal: "ConfirmModal",
      Segment: "Segment",
      Sheet: "Sheet",
      T: "T",
    },
    "@/components/Toast": { useToast: () => () => {} },
    "@/components/CalendarPicker": { CalendarPicker: "CalendarPicker" },
    "@/components/SubHeader": {
      goBack: () => {
        navigated = true;
      },
    },
    "@/theme": { colors: {}, radius: {} },
    "./api/client": {
      sessionGeneration: () => generation,
    },
    "./recordCommands": {
      createTransaction: (body, key) =>
        new Promise((resolve, reject) =>
          requests.push({ options: { body, key }, resolve, reject }),
        ),
    },
    "./DateField": { DateField: "DateField" },
    "./receiptImport/store": {
      getPending: () => pending,
      clearPending() {},
    },
    "./Session": { useSession: () => ({ invalidate() {} }) },
    "./ui": {
      CategoryIcon: "CategoryIcon",
      ErrorNotice: "ErrorNotice",
      Field: "Field",
      Loading: "Loading",
      Page: "Page",
      money: String,
      seoulDate: () => "2026-10-26",
      digits: (s) => s.replace(/\D/g, ""),
    },
    "./recordHooks": {
      useCategories: () => categories,
      useTransactions: () => existing,
    },
  };
  const cache = {};
  function load(file) {
    if (cache[file]) return cache[file];
    const exports = {};
    cache[file] = exports;
    const source = fs.readFileSync(
      require.resolve(`../src/service/${file}`),
      "utf8",
    );
    vm.runInNewContext(
      ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      }).outputText,
      {
        exports,
        Date,
        Error,
        require: (name) => {
          if (name in modules) return modules[name];
          return load(name.slice(2) + ".ts");
        },
      },
    );
    return exports;
  }
  const { ImportReview } = load("ImportReview.tsx");
  function render() {
    cursor = 0;
    const component = ImportReview();
    return component.type(component.props);
  }
  return {
    changeUser: () => { generation++; },
    addCandidate: () => pending.push({ ...candidate, title: "카페" }),
    existing,
    requests,
    candidate,
    pending,
    render,
    get navigated() {
      return navigated;
    },
    get rowUpdates() {
      return rowUpdates;
    },
  };
}

function findNode(root, type, predicate = () => true) {
  if (Array.isArray(root)) {
    for (const child of root) {
      const found = findNode(child, type, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!root || typeof root !== "object") return null;
  if (root.type === type && predicate(root.props)) return root;
  return findNode(root.props?.children, type, predicate);
}

test("review waits for duplicate lookup and blocks saving when the lookup fails", async () => {
  const screen = reviewScreen();
  let button = screen.render().props.footer.props;
  assert.equal(button.disabled, true);
  await button.onPress();
  assert.equal(screen.requests.length, 0);
  screen.existing.loading = false;
  screen.existing.error = new Error("offline");
  button = screen.render().props.footer.props;
  assert.equal(button.disabled, true);
  await button.onPress();
  assert.equal(screen.requests.length, 0);
  screen.existing.error = undefined;
  screen.existing.data = { items: [] };
  assert.equal(screen.render().props.footer.props.disabled, false);
});

test("an existing matching transaction is excluded before any save", () => {
  const screen = reviewScreen();
  screen.existing.loading = false;
  screen.existing.data = {
    items: [{ ...screen.candidate, occurredAt: "2026-10-26T12:00:00+09:00" }],
  };
  assert.equal(screen.render().props.footer.props.disabled, true);
});

test("changing accounts interrupts batch import before sending another transaction", async () => {
  const screen = reviewScreen();
  screen.addCandidate();
  screen.existing.loading = false;
  screen.existing.data = { items: [] };
  const saving = screen.render().props.footer.props.onPress();
  assert.equal(screen.requests.length, 1);
  screen.changeUser();
  screen.requests[0].resolve({});
  await saving;
  assert.equal(screen.requests.length, 1);
  assert.equal(screen.navigated, false);
});

test("a network retry sends the original body and idempotency key and stays locked on success", async () => {
  const screen = reviewScreen();
  screen.existing.loading = false;
  screen.existing.data = { items: [] };
  const saving = screen.render().props.footer.props.onPress();
  assert.equal(screen.requests.length, 1);
  const first = screen.requests[0];
  first.reject(Object.assign(new Error("offline"), { code: "NETWORK" }));
  await saving;
  assert.equal(screen.navigated, false);
  // The server may have saved the first request before its response was lost.
  screen.existing.data = {
    items: [{ ...screen.candidate, occurredAt: "2026-10-26T12:00:00+09:00" }],
  };
  const button = screen.render().props.footer.props;
  assert.equal(button.disabled, false);
  const retry = button.onPress();
  assert.equal(screen.requests.length, 2);
  assert.equal(screen.requests[1].options.body, first.options.body);
  assert.equal(screen.requests[1].options.key, first.options.key);
  screen.requests[1].resolve({});
  await retry;
  assert.equal(screen.navigated, true);
  assert.equal(screen.rowUpdates, 1, "success must not redraw the leaving review screen");
  assert.equal(screen.render().props.footer.props.disabled, true);
});

test("missing dates require a picker and offer to apply the first choice to all undated rows", async () => {
  const screen = reviewScreen();
  screen.candidate.date = "";
  screen.pending.push({ ...screen.candidate, title: "가상상점", amount: 3000 });
  screen.existing.loading = false;
  screen.existing.data = { items: [] };
  const pick = findNode(screen.render(), "Button", (p) => p.label === "날짜 선택하기");
  assert.ok(pick);
  await screen.render().props.footer.props.onPress();
  assert.equal(screen.requests.length, 0, "undated rows must never be saved");
  pick.props.onPress();
  const calendar = findNode(screen.render(), "CalendarPicker");
  assert.equal(calendar.props.visible, true);
  calendar.props.onConfirm("2026-10-25");
  const confirm = findNode(screen.render(), "ConfirmModal");
  assert.equal(confirm.props.visible, true);
  confirm.props.onConfirm();
  const updated = screen.render();
  assert.equal(findNode(updated, "Button", (p) => p.label === "날짜 선택하기"), null);
  const saving = updated.props.footer.props.onPress();
  assert.equal(screen.requests.length, 1);
  assert.equal(screen.requests[0].options.body.occurredAt, "2026-10-25T12:00:00+09:00");
  screen.requests[0].resolve({});
  await new Promise(setImmediate);
  assert.equal(screen.requests.length, 2);
  screen.requests[1].resolve({});
  await saving;
  assert.equal(screen.navigated, true);
});

test("image import prevents double taps, avoids state changes after navigation and unlocks on return", async () => {
  const slots = [];
  let cursor = 0;
  let navigated = false;
  let focused;
  const pickers = [];
  const modules = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [
          slots[index],
          (value) => {
            assert.equal(navigated, false, "state changed after navigation");
            slots[index] = value;
          },
        ];
      },
      useRef(initial) {
        const index = cursor++;
        return (slots[index] ??= { current: initial });
      },
      useCallback: (fn) => fn,
    },
    "expo-router": {
      router: {
        push: () => {
          navigated = true;
        },
      },
      useFocusEffect: (effect) => {
        focused = effect;
      },
    },
    "../ui": { seoulDate: () => "2026-10-27" },
    "expo-updates": {},
    "./diagnostics": { createImportDiagnostic() {} },
    "./ocr": {
      imageImportSupported: true,
      pickAndRecognize: () => new Promise((resolve) => pickers.push(resolve)),
    },
    "./parse": { parseReceipt: () => ({ items: [{ title: "CU" }] }) },
    "./store": { setPending() {} },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        require.resolve("../src/service/receiptImport/useImageImport.ts"),
        "utf8",
      ),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      exports,
      require: (name) => modules[name],
    },
  );
  const render = () => {
    cursor = 0;
    return exports.useImageImport();
  };
  const hook = render();
  const first = hook.start();
  await hook.start();
  assert.equal(pickers.length, 1);
  pickers[0]([{ text: "CU" }]);
  await first;
  assert.equal(navigated, true);
  assert.equal(render().busy, true);
  navigated = false;
  focused();
  const returned = render();
  assert.equal(returned.busy, false);
  const cancelled = returned.start();
  assert.equal(pickers.length, 2);
  pickers[1](null);
  await cancelled;
  assert.equal(render().busy, false);
});

test("image import asks to retry while Play services is still downloading the OCR model", async () => {
  const slots = [];
  let cursor = 0;
  const diagnostics = [];
  let failure;
  const modules = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], (value) => (slots[index] = value)];
      },
      useRef(initial) {
        const index = cursor++;
        return (slots[index] ??= { current: initial });
      },
      useCallback: (fn) => fn,
    },
    "expo-router": { router: { push() {} }, useFocusEffect() {} },
    "../ui": { seoulDate: () => "2026-10-27" },
    "expo-updates": {},
    "./diagnostics": {
      createImportDiagnostic: (...args) => (diagnostics.push(args), "diag"),
    },
    "./ocr": {
      imageImportSupported: true,
      getLastRecognitionStats: () => null,
      pickAndRecognize: async () => {
        throw failure;
      },
    },
    "./parse": { parseReceipt: () => ({ items: [] }) },
    "./store": { setPending() {} },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        require.resolve("../src/service/receiptImport/useImageImport.ts"),
        "utf8",
      ),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    { exports, require: (name) => modules[name] },
  );
  const render = () => {
    cursor = 0;
    return exports.useImageImport();
  };
  failure = Object.assign(new Error("preparing"), {
    code: "ERR_OCR_MODEL_DOWNLOADING",
  });
  await render().start();
  assert.equal(
    render().error,
    "글자 인식을 준비하고 있어요. 잠시 후 다시 시도해 주세요",
  );
  assert.equal(render().busy, false);
  assert.equal(diagnostics.length, 0);
  failure = new Error("broken");
  await render().start();
  assert.equal(
    render().error,
    "이 기기에서는 이미지를 읽지 못했어요. 직접 입력해 주세요",
  );
  assert.equal(diagnostics.length, 1);
});
