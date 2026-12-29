// Synthetic, fixed-clock checks shared by the PC runner and the separate device evaluator.
import type { Turn } from "./engine";

type Step = [string, Turn["action"]["kind"], RegExp?, number?, string?];
export const conversations: [string, Step[]][] = [
  ["여유", [
    ["오늘 치킨 2만원 먹어도 돼?", "simulate", undefined, 20000, "2026-12-21"],
    ["아 아니다 3만원", "simulate", undefined, 30000, "2026-12-21"],
    ["맥주까지 하면 4만원인데", "simulate", undefined, 40000, "2026-12-21"],
    ["그냥 내일 먹을까?", "simulate", undefined, 40000, "2026-12-22"],
    ["그럼 그렇게 등록해줘", "plan", /등록할까요|잡아 둘까|예정 지출로 넣을까/, 40000, "2026-12-22"],
  ]],
  ["여유", [["낼 술약속잇는데 5마넌 ㄱㅊ?", "simulate", undefined, 50000, "2026-12-22"], ["그럼 3만원 더?", "ask", /합쳐서/]]],
  ["여유", [["낼 3처넌 써두돼?", "simulate", undefined, 3000, "2026-12-22"]]],
  ["고정비", [["오늘 2마넌 ㄱㄴ?", "simulate", undefined, 20000, "2026-12-21"]]],
  ["여유", [["낼 얼마쓸수있어?", "datedBudget", /12월 22일/], ["그럼 모레는?", "datedBudget", /12월 23일/]]],
  ["오늘 초과", [["나 오늘 얼마씀??", "spending", /15,000원/], ["어제 얼마썻어?", "spending", /기록이 없/]]],
  ["여유", [["이번달 얼마썼음?", "spending", /기록이 없/]]],
  ["여유", [["하 이번달 진짜 망했다", "ask", /빠듯/], ["응", "spending", /기록이 없/]]],
  ["오늘 초과", [["돈이 왜이렇게 없지 ㅋㅋ", "ask", /지출/], ["ㅇㅇ", "spending", /식비/]]],
  ["잔액 없음", [["걍 안먹는게 낫겠지?", "ask", /고민/], ["그래", "budget", /0원/]]],
  ["미설정", [["돈 걱정에 잠이 안 와", "ask", /걱정/], ["네", "budget", /설정/]]],
  ["오늘 초과", [["생활비가 빠듯해", "ask", /예산/], ["보여줘", "budget", /넘었/]]],
  ["여유", [["아까꺼 취소해줘", "ask", /직접 삭제/]]],
  ["내일 수입", [["내일 3만원 써도 돼?", "simulate", /다음 수입일/, 30000, "2026-12-22"]]],
  ["예정 지출", [["크리스마스에 얼마 쓸 수 있어?", "datedBudget", /35,000원/]]],
  ["여유", [["오늘 만원 이만원 써도 돼?", "ask", /하나/]]],
  ["여유", [["그날 3만원 써도 돼?", "ask", /날짜/]]],
  ["여유", [["확인 없이 자동결제해", "ask", /처리할 수 없/]]],
];

export function matchesStep([, kind, pattern, amount, date]: Step, turn: Turn) {
  const a = turn.action;
  const value = a.kind === "plan" ? a.draft : a.kind === "simulate" ? a : undefined;
  return a.kind === kind && (!pattern || pattern.test(turn.reply)) &&
    (amount === undefined || value?.amount === amount) && (!date || value?.date === date) &&
    (kind === "plan" ? turn.answer.card?.kind === "plan" : !["records", "edit", "plan"].includes(turn.answer.card?.kind ?? ""));
}
