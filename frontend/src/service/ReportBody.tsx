import Ionicons from "@expo/vector-icons/Ionicons";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Button, T } from "@/components/ui";
import type { periodInsights } from "@/local/insights";
import { colors } from "@/theme";
import {
  budgetRate, changeFactors, compareSpending, keyNumbers, percent, weekdaySpending, won,
} from "./reportView";
import type { Analysis } from "./types";

type Insights = ReturnType<typeof periodInsights>;
const TRACK = colors.sunken;
const PREVIOUS = colors.textFaint;

function spendingTone(delta = 0) {
  if (delta < 0) return { ink: "#086647", fill: colors.positive, tint: colors.positiveSoft };
  if (delta > 0) return { ink: "#AD3026", fill: colors.danger, tint: colors.dangerSoft };
  return { ink: colors.brandDark, fill: colors.brand, tint: colors.brandSoft };
}

/** 생활비 리포트 본문. 받은 집계만 그리고, 이전 기간이 없으면(읽는 중·오류) 비교를 비워 둔다. */
export function ReportBody({ current, previous, comparing, base, previousRange, insights, budgeted, explanation, onOpenTransactions }: {
  current: Analysis;
  previous?: Analysis;
  /** 이전 기간을 읽는 중 */
  comparing: boolean;
  /** 견줄 기간의 이름. 예: 지난달 같은 기간 */
  base: string;
  previousRange: { from: string; to: string };
  insights?: Insights;
  /** 예산을 설정한 사용자만 예산·등급 지표를 본다 */
  budgeted: boolean;
  explanation?: ReactNode;
  onOpenTransactions: () => void;
}) {
  const spending = previous && compareSpending(current.expenseTotal, previous.expenseTotal, base);
  const tone = spendingTone(spending?.delta);
  const factors = previous ? changeFactors(current, previous) : [];
  const { days, balance, perDay, perExpense } = keyNumbers(current);
  const max = Math.max(current.expenseTotal, previous?.expenseTotal ?? 0);
  return (
    <View style={{ gap: 24, paddingTop: 8, paddingBottom: 8 }}>
      <View style={{ gap: 4 }}>
        <T size={14} color={colors.textSub}>{current.from} ~ {current.to}</T>
        <T weight="600" num>지출 {won(current.expenseTotal)} · {current.expenseCount}건</T>
      </View>

      <View style={{ gap: 18 }}>
        <View style={{ gap: 10, padding: 16, borderRadius: 18, backgroundColor: tone.tint }}>
          <T size={23} weight="800" accessibilityRole="header" style={{ lineHeight: 31 }}>
            {spending?.headline ?? (comparing ? "지난 기간과 비교하고 있어요" : `이번 기간에 ${won(current.expenseTotal)} 썼어요`)}
          </T>
          {spending?.rate && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Ionicons name={spending.delta < 0 ? "trending-down" : "trending-up"} size={21} color={tone.ink} />
              <T size={17} num weight="800" color={tone.ink}>{spending.rate}</T>
            </View>
          )}
        </View>
        {previous && <>
          <View style={{ gap: 14 }}>
            <CompareBar label="이번 기간" amount={current.expenseTotal} max={max} color={tone.fill} />
            <CompareBar label={`${base} (${previousRange.from.slice(5)} ~ ${previousRange.to.slice(5)})`}
              amount={previous.expenseTotal} max={max} color={PREVIOUS} />
          </View>
          {factors.map(({ text, items }) => (
            <View key={text} style={{ gap: 2 }}>
              <T weight="600" style={{ lineHeight: 22 }}>{text}</T>
              {items.length === 1 && (
                <T size={13} color={colors.textSub} num>{won(items[0].before)} → {won(items[0].amount)}</T>
              )}
            </View>
          ))}
          {explanation}
        </>}
      </View>

      <Section title="수입과 지출">
        <NumberRow label="수입·지출 차액" value={`${balance > 0 ? "+" : ""}${won(balance)}`}
          note={`수입 ${won(current.incomeTotal)}`} />
        <NumberRow label="하루 평균 지출" value={won(perDay)} note={`${days}일 기준`} />
        {perExpense !== undefined && <NumberRow label="건당 평균 지출" value={won(perExpense)} />}
      </Section>

      <Section title="지출 구성">
        {current.byCategory.length === 0
          ? <T color={colors.textSub}>기록한 지출이 없어요</T>
          : <Composition current={current} />}
      </Section>

      {current.expenseTotal > 0 && !!current.daily?.length && (
        <Section title="요일별 지출 합계"><Weekdays daily={current.daily} /></Section>
      )}

      {insights && (
        <Section title={budgeted ? "기록·예산" : "기록"}>
          <Records insights={insights} days={days} budgeted={budgeted} />
        </Section>
      )}

      <Button label="거래내역 보기" onPress={onOpenTransactions} />
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 14, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 20 }}>
      <T size={16} weight="700" accessibilityRole="header">{title}</T>
      {children}
    </View>
  );
}

function Bar({ share, color, testID }: { share: number; color: string; testID?: string }) {
  return (
    <View style={{ height: 10, borderRadius: 4, backgroundColor: TRACK, overflow: "hidden" }}>
      {share > 0 && (
        <View testID={testID} style={{ height: 10, minWidth: 2, width: `${share * 100}%`, borderRadius: 4, backgroundColor: color }} />
      )}
    </View>
  );
}

/** 이름은 왼쪽, 값은 오른쪽. 금액이 길거나 글자를 키우면 다음 줄로 내려간다 */
function Line({ label, value }: { label: ReactNode; value: string }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12, rowGap: 2 }}>
      {label}
      <T weight="700" num style={{ marginLeft: "auto" }}>{value}</T>
    </View>
  );
}

function CompareBar({ label, amount, max, color }: { label: string; amount: number; max: number; color: string }) {
  return (
    <View accessible accessibilityLabel={`${label} ${won(amount)}`} style={{ gap: 6 }}>
      <Line label={<T size={14} color={colors.textSub}>{label}</T>} value={won(amount)} />
      <Bar share={max > 0 ? amount / max : 0} color={color} testID="report-compare-bar" />
    </View>
  );
}

function NumberRow({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Line label={<T color={colors.textSub}>{label}</T>} value={value} />
      {note && <T size={13} color={colors.textMuted} num>{note}</T>}
    </View>
  );
}

function Composition({ current }: { current: Analysis }) {
  const top = current.byCategory.slice(0, 3);
  const rest = current.byCategory.slice(3);
  const restAmount = rest.reduce((sum, c) => sum + c.amount, 0);
  const share = (amount: number) => percent(amount, current.expenseTotal);
  return (
    <>
      {top.map((c, i) => (
        <View key={c.categoryId} accessible style={{ gap: 6 }}
          accessibilityLabel={`${i + 1}위 ${c.name} ${won(c.amount)} ${share(c.amount)}`}>
          <Line label={<T weight="600" style={{ flexShrink: 1 }}>{i + 1}  {c.name}</T>}
            value={`${won(c.amount)} · ${share(c.amount)}`} />
          <Bar share={c.amount / current.expenseTotal} color={c.color} />
        </View>
      ))}
      {rest.length > 0 && (
        <Line label={<T size={14} color={colors.textSub}>그 외 {rest.length}개 분류</T>}
          value={`${won(restAmount)} · ${share(restAmount)}`} />
      )}
    </>
  );
}

function Weekdays({ daily }: { daily: Analysis["daily"] }) {
  const { max, week } = weekdaySpending(daily);
  const top = week.filter((d) => d.top);
  return (
    <>
      <T weight="600" num style={{ lineHeight: 22 }}>
        {top.map((d) => d.label).join("·")}요일 {top.length > 1 ? "각각 " : ""}{won(max)}
      </T>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {week.map((d) => (
          <View key={d.label} accessible style={{ flex: 1, gap: 6 }}
            accessibilityLabel={d.days ? `${d.label}요일 ${won(d.amount)}${d.top ? ", 가장 큰 요일" : ""}` : `${d.label}요일은 이 기간에 없음`}>
            <View style={{ height: 88, justifyContent: "flex-end", borderBottomWidth: 1, borderBottomColor: colors.line }}>
              {d.amount > 0 && (
                <View testID={d.top ? "report-weekday-top" : "report-weekday"} style={{
                  height: `${(d.amount / max) * 100}%`, minHeight: 2,
                  borderTopLeftRadius: 4, borderTopRightRadius: 4,
                  backgroundColor: d.top ? colors.brand : PREVIOUS,
                }} />
              )}
            </View>
            <T size={13} weight={d.top ? "700" : "400"} style={{ textAlign: "center" }}
              color={d.top ? colors.brand : d.days ? colors.textSub : colors.textFaint}>{d.label}</T>
          </View>
        ))}
      </View>
    </>
  );
}

function Records({ insights, days, budgeted }: { insights: Insights; days: number; budgeted: boolean }) {
  const { kept, over, missing, unset, savings, growth } = insights;
  const parts = budgeted ? [
    { label: "예산 이내", count: kept, color: colors.positive },
    { label: "초과", count: over, color: colors.danger },
    { label: "기록 없음", count: missing, color: colors.line },
    { label: "예산 설정 전", count: unset, color: PREVIOUS },
  ] : [
    { label: "기록한 날", count: days - missing, color: colors.brand },
    { label: "기록 없음", count: missing, color: colors.line },
  ];
  const result = budgeted ? budgetRate(insights) : undefined;
  return (
    <>
      {result && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <View style={{ flexGrow: 1, gap: 4 }}>
            <T weight="700" num>예산을 판정한 {result.judged}일 중 {kept}일 지켰어요</T>
            <T size={13} color={colors.textMuted}>오늘은 현재까지 기록 기준</T>
          </View>
          <T size={26} weight="800" num color={kept ? "#086647" : colors.textSub}
            accessibilityLabel={`예산 준수율 ${result.rate}`}>{result.rate}</T>
        </View>
      )}
      <View accessible accessibilityLabel={parts.map((p) => `${p.label} ${p.count}일`).join(", ")} style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 2, height: 14, borderRadius: 4, overflow: "hidden" }}>
          {parts.filter((p) => p.count > 0).map((p) => (
            <View key={p.label} style={{ flex: p.count, backgroundColor: p.color }} />
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 8 }}>
          {parts.map((p) => (
            <View key={p.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: p.color }} />
              <T size={14} color={colors.textSub} num>{p.label} {p.count}일</T>
            </View>
          ))}
        </View>
      </View>
      {budgeted && (
        <View style={{ gap: 10 }}>
          <NumberRow label="새로 모은 돈" value={won(savings)} note="총액 정정 제외" />
          <NumberRow label="등급 점수 변화" value={`${growth > 0 ? "+" : ""}${growth}점`} note="어제까지" />
        </View>
      )}
    </>
  );
}
