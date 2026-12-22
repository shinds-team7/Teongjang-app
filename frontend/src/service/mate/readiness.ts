// What the AI 메이트 screen shows before a conversation can start. Pure, so it is unit-tested
// (test/mate-readiness.test.cjs). Device support comes only from AICore's answer, never a model list.
import type { NanoError, NanoStatus } from "./nanoTypes";

export type Readiness =
  | { kind: "checking" }
  | { kind: "ready" }
  /** Supported device, model not on it yet: the user starts the download. */
  | { kind: "download" }
  | { kind: "downloading"; bytes: number; total?: number; slow?: boolean; source?: "system" | "started" | "requested"; checks?: number }
  | { kind: "unsupported" }
  /** No Gemini Nano module in this app build (3.0 binaries, web, iOS): keep the "업데이트 중" notice. */
  | { kind: "missing" }
  | { kind: "retry"; reason: "busy" | "quota" | "preparing" | "disk" | "update" | "error"; retryMs: number; diagnostic?: string };

export function fromStatus(status: NanoStatus): Readiness {
  switch (status) {
    case "AVAILABLE":
      return { kind: "ready" };
    case "DOWNLOADABLE":
      return { kind: "download" };
    case "DOWNLOADING":
      return { kind: "downloading", bytes: 0 };
    case "UNAVAILABLE":
      return { kind: "unsupported" };
    case "MISSING":
      return { kind: "missing" };
  }
}

export function fromError(e: NanoError): Readiness {
  switch (e.code) {
    case "UNSUPPORTED":
      return { kind: "unsupported" };
    case "BUSY":
    case "IN_PROGRESS":
      return { kind: "retry", reason: "busy", retryMs: e.retryMs };
    case "QUOTA":
      return { kind: "retry", reason: "quota", retryMs: e.retryMs };
    case "PREPARING":
      return { kind: "retry", reason: "preparing", retryMs: 0 };
    case "DISK":
      return { kind: "retry", reason: "disk", retryMs: 0 };
    case "SYSTEM_UPDATE":
      return { kind: "retry", reason: "update", retryMs: 0 };
    default:
      return { kind: "retry", reason: "error", retryMs: 0 };
  }
}

/** Short screen copy for each state (메뉴명+상태; 설명은 조치가 필요할 때만). */
export function readinessText(r: Readiness): { title: string; body?: string; action?: string } {
  switch (r.kind) {
    case "checking":
      return { title: "AI 메이트 확인 중" };
    case "ready":
      return { title: "AI 메이트" };
    case "download":
      return { title: "AI 메이트 준비하기", body: "기기에 따라 용량과 시간이 달라요. 저장 공간을 확인하고 와이파이와 충전기를 연결해 주세요.", action: "준비하기" };
    case "downloading":
      if (r.slow || r.source === "system" || r.checks) {
        const progress = r.bytes > 0
          ? "마지막 진행 알림은 " + (r.bytes < 1000000 ? "1MB 미만" : mb(r.bytes)) + "예요."
          : "기기에서 받은 용량을 알려주지 않았어요.";
        return {
          title: r.checks ? "기기에서 아직 다운로드 중이라고 해요" : r.slow ? "준비가 늦어지고 있어요" : "기기에서 이미 다운로드 중이에요",
          body: progress + " 가계부로 돌아가도 돼요.",
          action: "상태 확인",
        };
      }
      return {
        title: r.bytes > 0 ? "AI 모델을 받고 있어요" : "다운로드를 기다리고 있어요",
        body: r.bytes > 0 ? mb(r.bytes) + " 받음" : "이 창을 닫고 가계부를 사용해도 돼요.",
        action: "상태 확인",
      };
    case "unsupported":
      return { title: "이 기기에서는 AI 메이트를 지원하지 않아요" };
    case "missing":
      return { title: "업데이트 중이에요" };
    case "retry":
      switch (r.reason) {
        case "busy":
        case "quota":
          return { title: "잠시 후 다시 시도해 주세요", action: "다시 시도" };
        case "preparing":
          return { title: "기기에서 AI 기능을 준비하고 있어요", body: "잠시 후 다시 시도해 주세요.", action: "다시 시도" };
        case "disk":
          return { title: "저장 공간을 확보해 주세요", action: "다시 시도" };
        case "update":
          return { title: "시스템 업데이트가 필요해요", body: "기기 설정에서 소프트웨어 업데이트 후 다시 시도해 주세요.", action: "다시 시도" };
        default:
          return { title: "AI 메이트를 열지 못했어요", action: "다시 시도" };
      }
  }
}

function mb(bytes: number) {
  return `${Math.floor(bytes / 1_000_000).toLocaleString("ko-KR")}MB`;
}
