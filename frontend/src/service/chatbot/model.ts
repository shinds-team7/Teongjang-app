import Ionicons from "@expo/vector-icons/Ionicons";
import { type ComponentProps } from "react";
import { ApiError } from "../api/client";
import type { ChatRequest, ChatResponse } from "../types";

export const mateImg = require("../../../assets/chatbot/mate.png");

export const MATE_KEY = "chatbot.mate";

export const COMPOSER_HINT = "궁금한 내용을 입력해보세요...";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-11-06" → "11/6(금)" */
export function whenText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d}(${WEEKDAYS[new Date(y, m - 1, d).getDay()]})`;
}

type IconName = ComponentProps<typeof Ionicons>["name"];

export type MateId = NonNullable<ChatRequest["mate"]>;

export type Proposal = NonNullable<ChatResponse["action"]>;

export type Schedule = NonNullable<Proposal["schedule"]>;

export type CardKind = "budget" | "top" | "compare";

export type Choice = { label: string; run: () => void };

/** ui: 화면 안내용 말풍선(인사·메뉴 안내·오류). 모델에 보내는 대화에서 뺀다. */
export type Msg = {
  id: number;
  from: "bot" | "me";
  text: string;
  card?: CardKind;
  choices?: Choice[];
  /** 예정 지출 제안. 한 줄 카드와 [반영 | 수정]을 붙인다 */
  schedule?: Schedule;
  income?: Proposal;
  used?: boolean;
  ui?: boolean;
};

export type Step = "loading" | "select" | "menu" | "chat";

/** AI 메이트 스타일. 처음 한 번 고르고, 이후엔 설정(톱니)에서만 바꾼다. */
export const mates: {
  id: MateId;
  name: string;
  desc: string;
  emoji: string;
  tint: string;
}[] = [
  {
    id: "ANALYST",
    name: "똑똑한 분석가",
    desc: "데이터로 꼼꼼하게 분석해주는 타입",
    emoji: "💡",
    tint: "#EEF3FF",
  },
  {
    id: "FRIEND",
    name: "다정한 친구",
    desc: "부드럽고 친절하게 알려주는 타입",
    emoji: "😊",
    tint: "#F3F0FF",
  },
  {
    id: "COACH",
    name: "따끔한 조언가",
    desc: "솔직하고 직설적으로 말해주는 타입",
    emoji: "🔥",
    tint: "#FFF2EA",
  },
];

export type TopicId = "today" | "analysis" | "record" | "plan";

/** 메뉴. ask가 있으면 그 질문을 바로 보내고, 없으면 안내와 예시 질문을 보여 준다. */
export const topics: {
  id: TopicId;
  title: string;
  desc: string;
  icon: IconName;
  ask?: string;
}[] = [
  { id: "today", title: "오늘 예산", desc: "오늘 얼마까지\n써도 되는지", icon: "wallet", ask: "오늘 얼마까지 써도 돼?" },
  { id: "analysis", title: "소비 분석", desc: "이번 달\n어디에 썼는지", icon: "stats-chart", ask: "이번 달 소비 분석해줘" },
  { id: "record", title: "지출 기록", desc: "말로 쓴 돈을\n기록해요", icon: "create" },
  { id: "plan", title: "예정 지출", desc: "약속을 말하면\n예정 지출로", icon: "calendar" },
];

export const topicIntro: Record<"record" | "plan", { text: string; quick: string[] }> = {
  record: {
    text: "쓴 돈을 말해 주세요. 확인한 뒤에 기록해요.",
    quick: ["점심 12000원", "어제 택시 8500원", "점심 12000원 저녁 18000원 썼어"],
  },
  plan: {
    text: "약속을 날짜와 함께 말해 주세요. 확인한 뒤에 예정 지출로 등록해요.",
    quick: ["다음 주 금요일 친구랑 술 약속", "이번 주말 데이트 10만원 잡아줘"],
  },
};

export function errorText(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === "CHAT_UNAVAILABLE")
      return "AI 메이트를 준비 중이에요. 연결 설정이 끝나면 답변을 받을 수 있어요.";
    if (e.code === "TOO_MANY_ATTEMPTS")
      return "질문이 많아서 잠시 쉬어야 해요. 조금 뒤에 다시 물어봐 주세요.";
    return e.message;
  }
  return "연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.";
}

/** 받침에 맞춘 조사("기본 배분" → "으로", "주말 넉넉히" → "로"). ㄹ 받침도 '로'. */
export function ro(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return "로";
  const jong = code % 28;
  return jong === 0 || jong === 8 ? "로" : "으로";
}

/** 'YYYY-MM-DD'에 날짜 더하기(UTC 기준이라 시간대와 무관). */
export function addDays(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const shortDate = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;

/** 이어진 봇 말풍선은 아바타 하나로 묶는다. */
export function groupBot(msgs: Msg[]) {
  const out: { from: Msg["from"]; items: Msg[] }[] = [];
  for (const m of msgs) {
    const last = out[out.length - 1];
    if (m.from === "bot" && last?.from === "bot") last.items.push(m);
    else out.push({ from: m.from, items: [m] });
  }
  return out;
}
