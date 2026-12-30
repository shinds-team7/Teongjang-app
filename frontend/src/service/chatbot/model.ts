import Ionicons from "@expo/vector-icons/Ionicons";
import { type ComponentProps } from "react";
import { ApiError } from "../api/client";
import type { ChatRequest, ChatResponse } from "../types";

/** 메뉴의 움직이는 캐릭터(세 메이트 공통). 배경은 화면과 같은 흰색으로 구워 두었다. */
export const mateVideo: number = require("../../../assets/chatbot/mate.mp4");
export const matePoster: number = require("../../../assets/chatbot/mate.jpg");

/** 선택 창·대화의 메이트별 그림. */
export const mateImg = {
  ANALYST: require("../../../assets/chatbot/analyst.png"),
  FRIEND: require("../../../assets/chatbot/friend.png"),
  COACH: require("../../../assets/chatbot/coach.png"),
};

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

/** AI 메이트 스타일. 처음 한 번 고르고, 이후엔 고양이에서만 바꾼다. */
export const mates: {
  id: MateId;
  name: string;
  desc: string;
  greeting: string;
  ink: string;
  tint: string;
}[] = [
  {
    id: "ANALYST",
    name: "루카",
    desc: "차분한 분석가",
    greeting: "오늘은 어떤 숫자가 궁금하세요?",
    ink: "#3457AC",
    tint: "#EEF3FF",
  },
  {
    id: "FRIEND",
    name: "모리",
    desc: "다정한 친구",
    greeting: "오늘은 뭐가 고민이야?",
    ink: "#7347A9",
    tint: "#F3EDFF",
  },
  {
    id: "COACH",
    name: "탄이",
    desc: "솔직한 코치",
    greeting: "자, 뭐부터 확인할까?",
    ink: "#A44617",
    tint: "#FFF1E4",
  },
];

export type TopicId = "buy" | "save" | "compare" | "plan";

export const profile = (id: MateId) => mates.find(m => m.id === id)!;

export const topics: { id: TopicId; title: string; desc: string; icon: IconName }[] = [
  { id: "buy", title: "지금 사도 될까?", desc: "구매 후 남는 생활비", icon: "bag-handle-outline" },
  { id: "save", title: "더 모을 수 있을까?", desc: "저축을 늘린 뒤 예산", icon: "wallet-outline" },
  { id: "compare", title: "지난달과 비교", desc: "같은 기간 지출 차이", icon: "git-compare-outline" },
  { id: "plan", title: "약속 비용 잡기", desc: "날짜별 지출 계획", icon: "calendar-outline" },
];

export const topicIntro: Record<Exclude<TopicId, "compare">, { text: string; quick: string[] }> = {
  buy: {
    text: "사고 싶은 물건과 가격을 알려 주세요.",
    quick: ["오늘 신발 8만원 사도 돼?", "내일 3만원 써도 돼?"],
  },
  save: {
    text: "얼마를 더 모으고 싶으세요?",
    quick: ["이번 달 5만원 더 모으면 얼마나 줄어?", "10만원 더 저축해도 괜찮아?"],
  },
  plan: {
    text: "약속 날짜와 내용을 알려 주세요.",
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
