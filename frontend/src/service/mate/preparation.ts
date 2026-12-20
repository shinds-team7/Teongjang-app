import { nano } from "./nano";
import { NanoError, toNanoError } from "./nanoTypes";
import { fromError, fromStatus, type Readiness } from "./readiness";

// The model download belongs to the app, not the route. Only attach after the age gate.
let view: ((state: Readiness) => void) | undefined;
type Job = { external?: boolean; checks?: number; started?: boolean; bytes: number; changed: number; off?: () => void };
let active: Job | undefined;
let pendingFailure: Readiness | undefined;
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
  view?.({
    kind: "downloading", bytes: active.bytes,
    slow: Date.now() - active.changed >= 60000,
    source: active.external ? "system" : active.started ? "started" : "requested",
    checks: active.checks ?? 0,
  });
  clearTimeout(timer);
  // Some devices stop emitting progress. Reconcile with AICore without starting a second download.
  timer = setTimeout(() => checkPreparation(), 30000);
}

function fail(error: NanoError, stage: "status" | "download") {
  const state = fromError(error);
  if (state.kind === "retry") {
    state.diagnostic = [stage, error.code, active ? String(active.bytes) + "B" : null].filter(Boolean).join(" · ");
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
    if (event.state === "failed") fail(new NanoError(event.code), "download");
    else if (event.state === "started") {
      if (!job.started) {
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
