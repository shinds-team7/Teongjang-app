// AI 메이트 테스트 앱(ai-preview)에서만 쓰는 예시 기록. 지난 9주(어제까지)에 지출 기록을 넣어
// 소비 분석·지난달 비교·예정 지출 금액 예측을 바로 시험할 수 있게 한다. 운영 앱에는 진입 버튼이 없다.
// 같은 멱등 키를 써서 여러 번 눌러도 한 번만 들어간다.
import { api } from "../api/client";
import type { Category } from "../types";
import { addDays } from "./korean";

const ITEMS: [category: string, title: string, amounts: number[], every: number][] = [
  ["식비", "점심", [9000, 11000, 12000, 8500], 1],
  ["식비", "저녁", [15000, 18000, 23000], 3],
  ["카페", "스타벅스", [4500, 5300, 6100], 2],
  ["교통", "택시", [8500, 12300, 6700], 5],
  ["교통", "버스", [1500], 2],
  ["여가", "술자리", [32000, 45000, 27000, 51000], 7],
  ["쇼핑", "다이소", [5000, 8000, 12000], 9],
  ["생활", "편의점", [3200, 6400, 12000], 4],
];

export async function addSampleLedger(today: string): Promise<number> {
  const cats = await api<Category[]>("/categories?type=EXPENSE");
  let added = 0;
  for (let back = 63; back >= 1; back--) {
    const date = addDays(today, -back);
    for (const [ci, [category, title, amounts, every]] of ITEMS.entries()) {
      if ((back + ci) % every !== 0) continue;
      const cat = cats.find((c) => c.name === category) ?? cats.find((c) => c.name === "기타") ?? cats[0];
      if (!cat) continue;
      await api("/transactions", {
        method: "POST",
        key: `ai-preview-sample-${date}-${ci}`,
        body: {
          type: "EXPENSE",
          title,
          amount: amounts[(back + ci) % amounts.length],
          categoryId: cat.id,
          occurredAt: `${date}T${String(9 + ci).padStart(2, "0")}:30:00+09:00`,
        },
      });
      added++;
    }
  }
  return added;
}
