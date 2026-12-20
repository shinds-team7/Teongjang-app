/// <reference types="node" />
/**
 * AI 메이트 답변 신고 → 운영자 Gmail(Vercel 서버리스 함수, 앱 웹과 같은 프로젝트 `/api/ai-report`).
 * Google Play 생성형 AI 정책의 앱 안 신고를 위해서만 둔다. DB·로그 저장 없이 메일 한 통만 보낸다.
 *
 * - 받는 주소는 여기 고정한다(요청으로 바꿀 수 없음). 보내는 계정은 Gmail API(gmail.send 범위) OAuth 토큰의 계정.
 * - 인증 정보는 Vercel 환경변수에만 둔다: GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN.
 *   없으면 503으로 답하고 아무것도 보내지 않는다(앱은 실패로 보여 준다).
 * - 받는 필드는 사유·추가 설명·(사용자가 고른 경우) 답변 원문·앱 버전·신고 번호뿐이다. 다른 필드가 있으면 거절한다.
 * - 신고 내용은 로그에 남기지 않는다(실패 단계와 상태 코드만). IP는 이 인스턴스 메모리의 횟수 제한에만 쓰고 저장하지 않는다.
 */

export const REPORT_TO = "ucmnuniverse@gmail.com";

export const REASONS = {
  WRONG: "잘못된 정보",
  OFFENSIVE: "부적절하거나 불쾌한 답변",
  PRIVACY: "개인정보 관련 문제",
  OTHER: "기타",
} as const;
export type ReasonCode = keyof typeof REASONS;

export const LIMITS = {
  bodyBytes: 4096,
  detailChars: 200,
  answerChars: 1500,
  /** 같은 IP(이 인스턴스 기준)에서 10분에 이만큼까지 */
  perIp: 5,
  /** 이 인스턴스 전체에서 10분에 이만큼까지(메일함·Gmail 발송 한도 보호) */
  perInstance: 30,
  windowMs: 10 * 60 * 1000,
  /** 같은 신고 번호를 다시 받으면 보내지 않고 성공으로 답하는 시간 */
  dedupeMs: 60 * 60 * 1000,
};

type Env = Partial<Record<"GMAIL_CLIENT_ID" | "GMAIL_CLIENT_SECRET" | "GMAIL_REFRESH_TOKEN", string>>;
type Deps = { fetch: typeof fetch; env: Env; now: () => number; log?: (stage: string, status?: number) => void };

export type Report = { id: string; reason: ReasonCode; detail?: string; answer?: string; appVersion: string };

const KEYS = new Set(["id", "reason", "detail", "answer", "appVersion"]);
const LINK = /https?:\/\/|www\.|[a-z0-9-]+\.(com|net|kr|io|xyz|me|app|ly)\b/i;
// 줄바꿈(\n)만 허용하고 다른 제어 문자는 거절한다.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/;

const chars = (s: string) => [...s].length;

/** Validates the JSON body. Returns the report or the reason it was refused (never echoes the content). */
export function parseReport(body: unknown): Report | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "shape" };
  const o = body as Record<string, unknown>;
  if (Object.keys(o).some((k) => !KEYS.has(k))) return { error: "field" };
  const { id, reason, detail, answer, appVersion } = o;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) return { error: "id" };
  if (typeof reason !== "string" || !(reason in REASONS)) return { error: "reason" };
  if (typeof appVersion !== "string" || !/^\d{1,2}\.\d{1,3}\.\d{1,3}$/.test(appVersion)) return { error: "version" };
  const text = (v: unknown, max: number): string | undefined | null => {
    if (v === undefined || v === null) return undefined;
    if (typeof v !== "string") return null;
    const t = v.trim().replace(/\r\n?/g, "\n");
    if (!t) return undefined;
    if (chars(t) > max || CONTROL.test(t) || LINK.test(t)) return null;
    return t;
  };
  const d = text(detail, LIMITS.detailChars);
  const a = text(answer, LIMITS.answerChars);
  if (d === null) return { error: "detail" };
  if (a === null) return { error: "answer" };
  return { id, reason: reason as ReasonCode, appVersion, ...(d ? { detail: d } : {}), ...(a ? { answer: a } : {}) };
}

function kst(ms: number) {
  const d = new Date(ms + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} (KST)`;
}

export function subjectOf(r: Report) {
  return `[텅장관리 AI 신고] ${REASONS[r.reason]} · v${r.appVersion}`;
}

export function mailText(r: Report, receivedAt: number) {
  return [
    `신고 접수 일시: ${kst(receivedAt)}`,
    `앱 버전: ${r.appVersion}`,
    `신고 사유: ${REASONS[r.reason]}`,
    `추가 설명: ${r.detail ?? "(없음)"}`,
    "",
    "신고 대상 AI 답변:",
    r.answer ?? "(사용자가 보내지 않음)",
    "",
    `신고 번호: ${r.id}`,
  ].join("\n");
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

/** RFC 822 message for Gmail `users.messages.send` (raw, base64url). Header values are fixed or validated above. */
export function rawMail(r: Report, receivedAt: number) {
  const body = b64(mailText(r, receivedAt)).replace(/.{76}/g, "$&\r\n");
  const msg = [
    `To: ${REPORT_TO}`,
    `Subject: =?UTF-8?B?${b64(subjectOf(r))}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
  return Buffer.from(msg, "utf8").toString("base64url");
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export function createHandler(deps: Deps) {
  const seen = new Map<string, number>();
  const hits = new Map<string, number[]>();
  let all: number[] = [];
  const log = deps.log ?? (() => {});

  const limited = (ip: string, now: number) => {
    const from = now - LIMITS.windowMs;
    all = all.filter((t) => t > from);
    const mine = (hits.get(ip) ?? []).filter((t) => t > from);
    if (mine.length >= LIMITS.perIp || all.length >= LIMITS.perInstance) return true;
    mine.push(now);
    all.push(now);
    hits.set(ip, mine);
    if (hits.size > 5000) hits.clear();
    return false;
  };

  async function send(r: Report, now: number): Promise<boolean> {
    const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN } = deps.env;
    const token = await deps.fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: GMAIL_CLIENT_ID!,
        client_secret: GMAIL_CLIENT_SECRET!,
        refresh_token: GMAIL_REFRESH_TOKEN!,
        grant_type: "refresh_token",
      }).toString(),
    });
    if (!token.ok) {
      log("token", token.status);
      return false;
    }
    const { access_token } = (await token.json()) as { access_token?: string };
    if (!access_token) {
      log("token", 0);
      return false;
    }
    const sent = await deps.fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ raw: rawMail(r, now) }),
    });
    if (!sent.ok) log("send", sent.status);
    return sent.ok;
  }

  return async function handle(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method" });
    if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json(415, { error: "type" });
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > LIMITS.bodyBytes) return json(413, { error: "size" });
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > LIMITS.bodyBytes) return json(413, { error: "size" });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return json(400, { error: "json" });
    }
    const report = parseReport(parsed);
    if ("error" in report) return json(400, { error: report.error });

    const now = deps.now();
    for (const [id, t] of seen) if (t < now - LIMITS.dedupeMs) seen.delete(id);
    if (seen.has(report.id)) return json(200, { ok: true });

    const env = deps.env;
    if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN) {
      log("config");
      return json(503, { error: "config" });
    }
    const ip = (request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? "").split(",")[0].trim();
    if (limited(ip || "unknown", now)) return json(429, { error: "rate" });

    try {
      if (!(await send(report, now))) return json(502, { error: "send" });
    } catch {
      log("network");
      return json(502, { error: "send" });
    }
    seen.set(report.id, now);
    return json(200, { ok: true });
  };
}

const handler = createHandler({
  fetch: (...args) => fetch(...args),
  env: process.env as Env,
  now: () => Date.now(),
  // 내용 없이 실패 단계·상태 코드만 Vercel 런타임 로그에 남긴다.
  log: (stage, status) => console.error(`ai-report ${stage}${status ? ` ${status}` : ""}`),
});

export function POST(request: Request) {
  return handler(request);
}
