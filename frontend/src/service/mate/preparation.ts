import { nano } from "./nano";
import { NanoError, toNanoError } from "./nanoTypes";
import { fromError, fromStatus, type Readiness } from "./readiness";

// The model download belongs to the app, not the route. Only attach after the age gate.
let view: ((state: Readiness) => void) | undefined;
type Job = { bytes: number; changed: number; off?: () => void };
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
  view?.({ kind: "downloading", bytes: active.bytes, slow: Date.now() - active.changed >= 60000 });
  clearTimeout(timer);
  // Some devices stop emitting progress. Reconcile with AICore without starting a second download.
  timer = setTimeout(checkPreparation, 30000);
}

export function startPreparation() {
  if (active) return;
  revision++;
  const job: Job = { bytes: 0, changed: Date.now() };
  active = job;
  showProgress();
  void nano.download((event) => {
    if (active !== job) return;
    if (event.state === "failed") finish(fromError(new NanoError(event.code)));
    else if (event.state === "completed") {
      stopWatching();
      checkPreparation();
    } else if (event.state === "progress" && event.bytes > job.bytes) {
      revision++;
      job.bytes = event.bytes;
      job.changed = Date.now();
      showProgress();
    }
  }).then((off) => {
    if (active === job) job.off = off;
    else off();
  }).catch((e) => {
    if (active === job) finish(fromError(toNanoError(e)));
  });
}

export function checkPreparation() {
  const id = ++revision;
  clearTimeout(timer);
  if (!active) view?.({ kind: "checking" });
  const failed = (e: unknown) => {
    if (id !== revision) return;
    if (!active) return finish(fromError(toNanoError(e)));
    revision++;
    showProgress();
  };
  timer = setTimeout(() => failed(new NanoError("PREPARING")), 12000);
  void nano.status().then((status) => {
    if (id !== revision) return;
    clearTimeout(timer);
    if (status === "DOWNLOADING") {
      if (!active) startPreparation();
      else showProgress();
    } else if (status === "DOWNLOADABLE" && active && Date.now() - active.changed < 60000) {
      showProgress();
    } else finish(fromStatus(status));
  }, failed);
}

export function observePreparation(set: (state: Readiness) => void) {
  view = set;
  if (pendingFailure) {
    set(pendingFailure);
    pendingFailure = undefined;
  } else {
    if (active) showProgress();
    checkPreparation();
  }
  return () => {
    if (view !== set) return;
    view = undefined;
    if (!active) {
      stopWatching();
      void nano.release();
    }
  };
}
