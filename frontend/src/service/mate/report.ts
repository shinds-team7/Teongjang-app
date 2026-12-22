// AI 메이트 답변 신고(Google Play 생성형 AI 정책의 앱 안 신고). 앱 웹과 같은 Vercel 프로젝트의 `/api/ai-report`가
// 운영자 메일로 보낸다(frontend/api/ai-report.ts). 보내는 것: 사유, 추가 설명(선택), 사용자가 고른 경우 답변 원문, 앱 버전,
// 다시 보내기 중복을 막는 무작위 신고 번호. 질문·대화·가계부·기기/광고 ID·말투는 보내지 않는다. Pure except `sendReport`'s fetch.

export const REPORT_REASONS = [
  { code: "WRONG", label: "잘못된 정보" },
  { code: "OFFENSIVE", label: "부적절하거나 불쾌한 답변" },
  { code: "PRIVACY", label: "개인정보 관련 문제" },
  { code: "OTHER", label: "기타" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["code"];

export const DETAIL_MAX = 200;
export const ANSWER_MAX = 1500;
export const REPORT_URL = "https://project2-flex-sh.vercel.app/api/ai-report";

export type ReportPayload = { id: string; reason: ReportReason; detail?: string; answer?: string; appVersion: string };

/** Random id for one report draft; retries of the same draft reuse it so the server sends one mail. */
export function newReportId(random: () => number = Math.random) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 24; i++) s += abc[Math.floor(random() * abc.length)];
  return s;
}

export function buildReport(input: {
  id: string;
  reason: ReportReason;
  detail: string;
  answer: string;
  includeAnswer: boolean;
  appVersion: string;
}): ReportPayload {
  const detail = [...input.detail.trim()].slice(0, DETAIL_MAX).join("");
  const answer = [...input.answer.replace(/\*\*/g, "").trim()].slice(0, ANSWER_MAX).join("");
  return {
    id: input.id,
    reason: input.reason,
    appVersion: input.appVersion,
    ...(detail ? { detail } : {}),
    ...(input.includeAnswer && answer ? { answer } : {}),
  };
}

export type ReportFailure = "offline" | "rate" | "rejected" | "failed";

export class ReportError extends Error {
  constructor(readonly kind: ReportFailure) {
    super(kind);
  }
}

/** Short message under the send button. The draft stays so the user can retry. */
export function reportErrorText(kind: ReportFailure) {
  switch (kind) {
    case "offline":
      return "인터넷 연결을 확인하고 다시 시도해 주세요.";
    case "rate":
      return "잠시 후 다시 시도해 주세요.";
    case "rejected":
      return "보낼 수 없는 내용이 있어요. 링크를 빼고 다시 시도해 주세요.";
    default:
      return "보내지 못했어요. 다시 시도해 주세요.";
  }
}

/** Sends one report. Resolves only when the server accepted it; otherwise throws ReportError. */
export async function sendReport(
  payload: ReportPayload,
  { url = REPORT_URL, fetchImpl = fetch, timeoutMs = 15000 }: { url?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (res.ok) {
      const receipt = await res.json().catch(() => null);
      if (receipt?.ok !== true) throw new ReportError("failed");
      return;
    }
  } catch (error) {
    if (error instanceof ReportError) throw error;
    throw new ReportError("offline");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) throw new ReportError("rate");
  if (res.status === 400 || res.status === 413) throw new ReportError("rejected");
  throw new ReportError("failed");
}
