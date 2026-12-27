import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useCallback, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Donut } from "@/components/Donut";
import { Button, Card, Screen, Segment, Sheet, T } from "@/components/ui";
import {
  CategoryIcon,
  ErrorNotice,
  Loading,
  money,
  seoulDate,
  usePreviousWhileLoading,
  useTodayBudget,
} from "./ui";
import { useAnalysis } from "./recordHooks";
import { colors } from "@/theme";
import { store } from "@/local";
import { periodInsights } from "@/local/insights";
import { useSession } from "./Session";
import { ReportExplanation } from "./ReportExplanation";
import { monthReportRange, reportRange } from "./periodReport";
const SPANS = [
  [3, "3개월"],
  [6, "6개월"],
  [12, "1년"],
] as const;
/** 태블릿에서 차트가 화면을 다 차지하지 않게 두는 상한 */
const CHART_MAX = 360;
export function AnalysisScreen() {
  // 첫 그림은 창 너비(화면 여백 16·카드 여백 20)로 어림하고, 배치되면 실제 카드 안쪽 너비를 쓴다
  const { width: windowWidth } = useWindowDimensions();
  const [chartWidth, setChartWidth] = useState<number>();
  const chartSize = Math.min(Math.floor(chartWidth ?? windowWidth - 72), CHART_MAX);
  const [period, setPeriod] = useState("month");
  const [report, setReport] = useState<"month" | "cycle">();
  // "전체"에서 고르는 기간(개월). 서버가 한 번에 읽는 최대 366일 안이다
  const [span, setSpan] = useState(12);
  const [spanOpen, setSpanOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selection, setSelection] = useState<{
    from: string;
    to: string;
    categoryId: number;
  }>();
  // 카테고리 거래내역을 보고 돌아올 때는 보던 기간을 그대로 둔다
  const openedCategory = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (openedCategory.current) {
        openedCategory.current = false;
        return;
      }
      setPeriod("month");
      setSpan(12);
      setOffset(0);
      setSelection(undefined);
    }, []),
  );
  const { user, revision } = useSession();
  const today = useTodayBudget(!!user?.onboarded);
  const date = today.data?.date ?? seoulDate();
  // 월은 지난달 같은 기간, 수입일 기준은 바로 앞의 같은 일수와 비교한다(비교는 하나만 보여 준다)
  const cycle = report === "cycle" && !!today.data;
  const range = !report ? undefined
    : cycle && today.data ? reportRange(today.data.cycleStart, date)
    : monthReportRange(date);
  const current = useAnalysis(range
    ? { from: range.start, to: range.end } : null);
  const previous = useAnalysis(range
    ? { from: range.previousStart, to: range.previousEnd } : null);
  const [info, setDetails] = useState<{ start: string; end: string; data: ReturnType<typeof periodInsights> }>();
  const start = range?.start, end = range?.end;
  const details = info && info.start === start && info.end === end ? info.data : undefined;
  useEffect(() => {
    let alive = true;
    if (start && end) void store.run(s => periodInsights(s, start, end)).then(v => {
      if (alive) setDetails({ start, end, data: v });
    }).catch(() => {});
    return () => { alive = false; };
  }, [start, end, revision]);
  const summary = current.data;
  const difference = summary && previous.data
    ? summary.expenseTotal - previous.data.expenseTotal : undefined;
  const d = new Date(date + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  const month = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1),
  );
  const monthEnd = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  )
    .toISOString()
    .slice(0, 10);
  const monday = new Date(
    d.getTime() + ((period === "week" ? offset * 7 : 0) - day) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const sunday = new Date(
    d.getTime() + ((period === "week" ? offset * 7 : 0) + 6 - day) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  // "전체" covers the last `span` months up to today (12 months is at most 366 days, the longest range the API accepts).
  const spanStart = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - span, d.getUTCDate() + 1),
  )
    .toISOString()
    .slice(0, 10);
  const from =
    period === "week"
      ? monday
      : period === "month"
        ? month.toISOString().slice(0, 10)
        : spanStart;
  const to = period === "week" ? sunday : period === "month" ? monthEnd : date;
  const baseMonday = new Date(d.getTime() - day * 86400000).toISOString().slice(0, 10);
  const baseSunday = new Date(d.getTime() + (6 - day) * 86400000).toISOString().slice(0, 10);
  const baseMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const baseMonthEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  // 세 기본 기간을 함께 읽어 두면 탭을 바꾸는 순간 이미 그릴 데이터가 있다.
  const weekResult = useAnalysis({ from: baseMonday, to: baseSunday });
  const monthResult = useAnalysis({ from: baseMonth.toISOString().slice(0, 10), to: baseMonthEnd });
  const allResult = useAnalysis({ from: spanStart, to: date });
  const shiftedResult = useAnalysis(offset !== 0 && period !== "all"
    ? { from, to } : null);
  const result = offset !== 0 && period !== "all" ? shiftedResult
    : period === "week" ? weekResult : period === "month" ? monthResult : allResult;
  const { displayData: s } = usePreviousWhileLoading(result.data, result.loading);
  const selected =
    selection?.from === from && selection.to === to
      ? s?.byCategory.find((c) => c.categoryId === selection.categoryId)
      : undefined;
  return (
    <Screen>
      <Segment
        animated
        items={[
          { key: "week", label: "이번 주" },
          { key: "month", label: "이번 달" },
          { key: "all", label: "전체" },
        ]}
        value={period}
        onChange={(value) => {
          setPeriod(value);
          setOffset(0);
          setSelection(undefined);
        }}
      />
      <ErrorNotice error={today.error} retry={today.retry} />
      <Button label={user?.onboarded ? "이번 달·수입일 리포트" : "이번 달 리포트"} variant="soft"
        onPress={() => setReport("month")} />
      <Sheet visible={!!report} title="생활비 리포트" onClose={() => setReport(undefined)}>
        <ScrollView contentContainerStyle={{ gap: 10 }}>
        {today.data && <Segment items={[{ key: "month", label: "이달 1일부터" }, { key: "cycle", label: "수입일부터" }]}
          value={report ?? "month"} onChange={value => setReport(value === "cycle" ? "cycle" : "month")} />}
        <ErrorNotice error={current.error} retry={current.retry} />
        <ErrorNotice error={previous.error} retry={previous.retry} />
        {current.loading && <Loading />}
        {range && !current.loading && summary && summary.from === range.start && summary.to === range.end && (
          <View style={{ gap: 12, paddingVertical: 16 }}>
            <T weight="700">{range.start} ~ {range.end}</T>
            <ReportHeading>수입·지출</ReportHeading>
            <T>수입 {money(summary.incomeTotal)}원</T>
            <T weight="800" size={20}>지출 {money(summary.expenseTotal)}원 · {summary.expenseCount}건</T>
            {difference !== undefined && previous.data?.from === range.previousStart && previous.data.to === range.previousEnd && (
              <T>{cycle ? "직전 같은 일수" : "지난달 같은 기간"}({range.previousStart.slice(5)} ~ {range.previousEnd.slice(5)}) 지출 {money(previous.data.expenseTotal)}원보다{" "}
                {difference === 0 ? "지출이 같아요" : `${money(Math.abs(difference))}원 ${difference > 0 ? "더 썼어요" : "덜 썼어요"}`}</T>
            )}
            {previous.data?.from === range.previousStart && previous.data.to === range.previousEnd &&
              !previous.loading && !previous.error && !current.error && (
                <ReportExplanation key={`${report}:${start}:${end}:${revision}`}
                  current={summary} previous={previous.data} />
              )}
            {summary.byCategory.length > 0 && <>
              <ReportHeading>많이 쓴 분류</ReportHeading>
              {summary.byCategory.slice(0, 3).map(c => (
                <T key={c.categoryId}>{c.name} · {money(c.amount)}원</T>
              ))}
              {!!details?.top && <T>지출 합계가 가장 큰 요일 · {details.top}</T>}
            </>}
            {details && <>
              <ReportHeading>기록·예산</ReportHeading>
              {user?.onboarded ? <>
                <T>예산 이내 {details.kept}일 · 초과 {details.over}일 · 기록 없음 {details.missing}일</T>
                {details.unset > 0 && <T>예산 설정 전 기록 {details.unset}일</T>}
                <T size={13} color={colors.textSub}>예산 이내·초과는 기록이 있는 날만 세요. 오늘은 현재까지의 지출 기준이에요.</T>
                <T>새로 모은 돈 {money(details.savings)}원 · 총액 정정 제외</T>
                <T>어제까지 캐릭터 점수 변화 {details.growth > 0 ? "+" : ""}{details.growth}점</T>
              </> : <T>기록이 없는 날 {details.missing}일</T>}
            </>}
            <Button label="거래내역 보기" onPress={() => {
              setReport(undefined);
              openedCategory.current = true;
              router.push({
                pathname: "/category-transactions",
                params: { from: range.start, to: range.end },
              });
            }} />
          </View>
        )}
        </ScrollView>
      </Sheet>
      <ErrorNotice error={result.error} retry={result.retry} />
      {result.loading && !s && <Loading />}
      {s && (
        <>
          <Card style={{ alignItems: "center", gap: 12 }}>
            {period === "all" ? (
              <View
                style={{
                  flexDirection: "row",
                  alignSelf: "stretch",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <T size={18} weight="800" style={{ flex: 1 }}>
                  기록한 지출 {s.expenseCount}건
                </T>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="분석 기간 선택"
                  onPress={() => setSpanOpen(true)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    minHeight: 44,
                    paddingHorizontal: 10,
                  }}
                >
                  <T weight="700">
                    {SPANS.find(([months]) => months === span)?.[1]}
                  </T>
                  <Ionicons
                    name="chevron-down"
                    size={16}
                    color={colors.textSub}
                  />
                </Pressable>
              </View>
            ) : (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    alignSelf: "stretch",
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      period === "week" ? "이전 주" : "이전 달"
                    }
                    onPress={() => {
                      setOffset((x) => x - 1);
                      setSelection(undefined);
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Ionicons
                      name="chevron-back"
                      size={22}
                      color={colors.text}
                    />
                  </Pressable>
                  <T weight="700" style={{ flex: 1, textAlign: "center" }}>
                    {period === "week"
                      ? `${shortDay(from)} ~ ${shortDay(to)}`
                      : `${month.getUTCFullYear()}년 ${month.getUTCMonth() + 1}월`}
                  </T>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      period === "week" ? "다음 주" : "다음 달"
                    }
                    onPress={() => {
                      setOffset((x) => x + 1);
                      setSelection(undefined);
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Ionicons
                      name="chevron-forward"
                      size={22}
                      color={colors.text}
                    />
                  </Pressable>
                </View>
                <T size={20} weight="800" style={{ alignSelf: "flex-start" }}>
                  기록한 지출 {s.expenseCount}건
                </T>
              </>
            )}
            <View
              onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
              style={{ alignSelf: "stretch", alignItems: "center" }}
            >
              <Donut
                size={chartSize}
                stroke={Math.round(chartSize * 0.19)}
                total={s.expenseTotal}
                selectedIndex={
                  selected ? s.byCategory.indexOf(selected) : undefined
                }
                onSelect={(index) =>
                  setSelection({
                    from,
                    to,
                    categoryId: s.byCategory[index].categoryId,
                  })
                }
                segments={s.byCategory.map((c) => ({
                  value: c.amount,
                  color: c.color,
                  accessibilityLabel: `${c.name}, ${money(c.amount)}원, ${c.count}건`,
                  label:
                    c.ratio >= 0.06
                      ? `${Math.round(c.ratio * 100)}%`
                      : undefined,
                }))}
              >
                {/* 고른 분류는 빈 가운데에 보여 차트 크기와 위치가 그대로다 */}
                {selected && (
                  <View
                    accessibilityLiveRegion="polite"
                    pointerEvents="none"
                    style={{
                      width: Math.floor(chartSize * 0.56),
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <T weight="700" numberOfLines={2} style={{ textAlign: "center" }}>
                      {selected.name}
                    </T>
                    <T size={16} weight="800" num numberOfLines={1} adjustsFontSizeToFit>
                      {money(selected.amount)}원
                    </T>
                    <T size={13}>
                      {selected.count}건 · {Math.round(selected.ratio * 100)}%
                    </T>
                  </View>
                )}
              </Donut>
            </View>
            <View style={{ alignSelf: "stretch", gap: 14, marginTop: 8 }}>
              <TotalBar label="수입" amount={s.incomeTotal} color={colors.brand}
                max={Math.max(s.incomeTotal, s.expenseTotal)} />
              <TotalBar label="지출" amount={s.expenseTotal} color={colors.text}
                max={Math.max(s.incomeTotal, s.expenseTotal)} />
            </View>
          </Card>
          <Card>
            <T size={17} weight="700">
              카테고리별 사용 현황
            </T>
            {s.byCategory.length === 0 && (
              <T style={{ paddingVertical: 24 }}>기록한 지출이 없어요</T>
            )}
            <View
              style={{
                flexDirection: "row",
                height: 12,
                borderRadius: 6,
                overflow: "hidden",
                gap: 2,
                marginTop: 14,
              }}
            >
              {s.byCategory.map((c) => (
                <Pressable
                  key={c.categoryId}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.name} 카테고리 정보 보기`}
                  accessibilityState={{
                    selected: selected?.categoryId === c.categoryId,
                  }}
                  onPress={() =>
                    setSelection({ from, to, categoryId: c.categoryId })
                  }
                  style={{ flex: c.amount, backgroundColor: c.color }}
                />
              ))}
            </View>
            <View style={{ gap: 18, marginTop: 20 }}>
              {s.byCategory.map((c) => (
                <Pressable
                  key={c.categoryId}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.name} 카테고리 거래내역 보기`}
                  onPress={() => {
                    openedCategory.current = true;
                    router.push({
                      pathname: "/category-transactions",
                      params: {
                        categoryId: String(c.categoryId),
                        name: c.name,
                      },
                    });
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <CategoryIcon icon={c.icon} color={c.color} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                      }}
                    >
                      <T weight="600">
                        {c.name} <T size={12}>{c.count}건</T>
                      </T>
                      <T weight="700">{money(c.amount)}원</T>
                    </View>
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <View
                        style={{
                          flex: 1,
                          height: 6,
                          backgroundColor: colors.bg,
                          borderRadius: 3,
                        }}
                      >
                        <View
                          style={{
                            height: 6,
                            width: `${c.ratio * 100}%`,
                            backgroundColor: c.color,
                            borderRadius: 3,
                          }}
                        />
                      </View>
                      <T size={12} color={colors.textMuted}>
                        {money(c.amount)} / {money(s.expenseTotal)}
                      </T>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          </Card>
        </>
      )}
      <Sheet
        visible={spanOpen && period === "all"}
        title="분석 기간 선택"
        onClose={() => setSpanOpen(false)}
      >
        <View style={{ gap: 8 }}>
          {SPANS.map(([months, label]) => (
            <Button
              key={months}
              label={label}
              accessibilityLabel={`${label} 기간으로 보기`}
              variant={months === span ? "primary" : "neutral"}
              onPress={() => {
                setSpan(months);
                setSelection(undefined);
                setSpanOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

/** 수입·지출 한 줄. 두 줄이 같은 max를 써서 막대 길이로 바로 비교된다 */
function TotalBar({ label, amount, max, color }: {
  label: string;
  amount: number;
  max: number;
  color: string;
}) {
  return (
    <View accessible accessibilityLabel={`${label} ${money(amount)}원`} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <T weight="600">{label}</T>
        <T weight="700" num style={{ flexShrink: 1, textAlign: "right" }}>{money(amount)}원</T>
      </View>
      <View testID={`${label}-track`}
        style={{ height: 10, borderRadius: 5, overflow: "hidden", backgroundColor: colors.sunken }}>
        <View testID={`${label}-bar`} style={{
          height: 10,
          width: `${max > 0 ? (amount / max) * 100 : 0}%`,
          borderRadius: 5,
          backgroundColor: color,
        }} />
      </View>
    </View>
  );
}

function shortDay(date: string) {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function ReportHeading({ children }: { children: string }) {
  return (
    <T size={13} weight="700" color={colors.textSub} accessibilityRole="header" style={{ marginTop: 6 }}>
      {children}
    </T>
  );
}
