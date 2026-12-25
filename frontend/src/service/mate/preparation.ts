import { nano } from "./nano";
import { NanoError, toNanoError } from "./nanoTypes";
import { fromError, fromStatus, type Readiness } from "./readiness";

// The model download belongs to the app, not the route. Only attach after the age gate.
let view: ((state: Readiness) => void) | undefined;
type Job = { external?: boolean; checks?: number; started?: boolean; total?: number; bytes: number; changed: number; off?: () => void };
let active: Job | undefined;
let pendingFailure: Readiness | undefined;
// Safe to show in version details. No raw exception or user content.
let lastStage = "미확인";
export const latestPreparation = () => lastStage;
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function stopWatching() {
  clearTimeout(timer);
  revision++;
  active?.off?.();
  active = undefined;
}

function finish(state: Readiness) {
  stopWatching();
  if (view) view(state);
  else {
    if (state.kind === "retry") pendingFailure = state;
    void nano.release();
  }
}

function showProgress() {
  if (!active) return;
  lastStage = [active.external ? "시스템 다운로드 중" : active.started ? "시작 신호 받음" : "시작 신호 대기",
    active.bytes ? active.bytes + "B" : "진행량 미수신"].join(" · ");
  view?.({
    kind: "downloading", bytes: active.bytes, ...(active.total ? { total: active.total } : {}),
    slow: Date.now() - active.changed >= 60000,
    source: active.external ? "system" : active.started ? "started" : "requested",
    checks: active.checks ?? 0,
  });
  clearTimeout(timer);
  // Some devices stop emitting progress. Reconcile with AICore without starting a second download.
  timer = setTimeout(() => checkPreparation(), 30000);
}

function fail(error: NanoError, stage: "status" | "download", sdkCode?: number) {
  const state = fromError(error);
  lastStage = [stage, error.code, Number.isInteger(sdkCode) ? "SDK " + sdkCode : null,
    active?.bytes ? active.bytes + "B" : null].filter(Boolean).join(" · ");
  if (state.kind === "retry") {
    state.diagnostic = lastStage;
  }
  finish(state);
}

export function startPreparation() {
  if (active) return;
  revision++;
  const job: Job = { bytes: 0, changed: Date.now() };
  active = job;
  showProgress();
  void nano.download((event) => {
    if (active !== job) return;
    if (event.state === "failed") fail(new NanoError(event.code), "download", event.sdkCode);
    else if (event.state === "started") {
      const total = event.total;
      const validTotal = total !== undefined && Number.isSafeInteger(total) && total > 0;
      if (!job.started || validTotal) {
        if (validTotal) job.total = total;
        job.started = true;
        showProgress();
      }
    } else if (event.state === "completed") {
      stopWatching();
      checkPreparation();
    } else if (event.state === "progress" && event.bytes > job.bytes) {
      revision++;
      job.started = true;
      job.checks = 0;
      job.bytes = event.bytes;
      job.changed = Date.now();
      showProgress();
    }
  }).then((off) => {
    if (active === job) job.off = off;
    else off();
  }).catch((e) => {
    if (active === job) fail(toNanoError(e), "download");
  });
}

export function checkPreparation(manual = false) {
  const lastFailure = pendingFailure;
  pendingFailure = undefined;
  const id = ++revision;
  clearTimeout(timer);
  if (!active || manual) view?.({ kind: "checking" });
  const failed = (e: unknown) => {
    if (id !== revision) return;
    fail(toNanoError(e), "status");
  };
  timer = setTimeout(() => failed(new NanoError("PREPARING")), 12000);
  void nano.status().then((status) => {
    if (id !== revision) return;
    clearTimeout(timer);
    lastStage = status;
    if (status === "DOWNLOADING") {
      // AICore already owns this download. Only DOWNLOADABLE permits a new request.
      active ??= { bytes: 0, changed: Date.now(), external: true };
      if (manual) active.checks = (active.checks ?? 0) + 1;
      showProgress();
    } else if (status === "DOWNLOADABLE" && active && !manual && !active.external && Date.now() - active.changed < 60000) {
      showProgress();
    } else if (status === "DOWNLOADABLE" && lastFailure) finish(lastFailure);
    else finish(fromStatus(status));
  }, failed);
}

export function observePreparation(set: (state: Readiness) => void) {
  view = set;
  if (active) showProgress();
  checkPreparation();
  return () => {
    if (view !== set) return;
    view = undefined;
    if (!active || active.external) {
      stopWatching();
      void nano.release();
    }
  };
}
