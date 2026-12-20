import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Button, Card, Screen, Segment, Sheet, T } from "@/components/ui";
import { MonthCalendar } from "@/components/MonthCalendar";
import { CsvActions } from "./CsvActions";
import {
  CategoryIcon,
  ErrorNotice,
  Loading,
  money,
  seoulDate,
  toSeoulInput,
  usePreviousWhileLoading,
  useResource,
} from "./ui";
import type { ScheduledExpense, Transaction } from "./types";
import { dayAmounts, historyGroups } from "./historyRows";
import { colors, floating, pressTransition } from "@/theme";
import { useTabReselect } from "@/components/tabReselect";
import { useServerExtensions } from "./serverExtensions";
import { usePaymentImportState } from "./paymentNotifications/usePaymentImport";
import { useSession } from "./Session";
import { scheduledDetailHref } from "./ScheduledExpensesScreen";
// 서버가 거래의 카테고리를 찾지 못하면 category가 null로 온다(docs/contracts/app-api.yaml Transaction).
const NO_CATEGORY = {
  name: "카테고리 없음",
  icon: "pricetag",
  color: colors.textMuted,
};
const categoryOf = (t: { category: Transaction["category"] }) =>
  t.category ?? NO_CATEGORY;
const txDate = (t: Transaction) => toSeoulInput(t.occurredAt).slice(0, 10);
const FILTERS = ["ALL", "EXPENSE", "INCOME"] as const;
type Filter = (typeof FILTERS)[number];
export function TransactionsScreen() {
  const { user } = useSession();
  const payments = usePaymentImportState();
  const reviewCount = user && payments.owner === String(user.id) && payments.status?.enabled
    ? payments.problems.length : 0;
  const extensions = useServerExtensions();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [pagerWidth, setPagerWidth] = useState(0);
  const pager = useRef<ScrollView>(null);
  // 바깥 세로 스크롤. 한 화면 넘게 내려가면 오른쪽 아래 [맨 위로]를 띄우고, [내역] 탭을 다시 눌러도 맨 위로 간다
  const scroll = useRef<ScrollView>(null);
  const [showTop, setShowTop] = useState(false);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    setShowTop(contentOffset.y > layoutMeasurement.height);
  }, []);
  const scrollTop = useCallback(() => {
    scroll.current?.scrollTo({ y: 0, animated: true });
  }, []);
  useTabReselect("/transactions", scrollTop);
  const mouseStart = useRef<number | null>(null);
  const chooseFilter = (value: Filter) => {
    setFilter(value);
    pager.current?.scrollTo({
      x: FILTERS.indexOf(value) * pagerWidth,
      animated: true,
    });
  };
  const [y, m] = seoulDate().split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1 + offset, 1));
  const from = month.toISOString().slice(0, 10);
  const to = new Date(
    Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0),
  )
    .toISOString()
    .slice(0, 10);
  const { data, error, loading, retry } = useResource<{ items: Transaction[] }>(
    `/transactions?from=${from}&to=${to}`,
  );
  const { displayData } = usePreviousWhileLoading(data, loading);
  const items = displayData?.items ?? NO_TRANSACTIONS;
  // 예정 지출(음성·AI 메이트·달력에서 등록)은 같은 달 것을 따로 받아 달력과 목록에 "예정"으로 함께 보여 준다.
  // 예정 API가 없는 구버전 서버에서는 부르지 않고, 실패해도 실제 거래 내역은 그대로 보인다.
  const planned = useResource<{ items: ScheduledExpense[] }>(
    extensions.available ? `/scheduled-expenses?from=${from}&to=${to}` : null,
  );
  const { displayData: plannedData } = usePreviousWhileLoading(
    planned.data,
    planned.loading,
  );
  const plans =
    extensions.available && !planned.error
      ? (plannedData?.items ?? NO_PLANS)
      : NO_PLANS;
  const total = (type: string) =>
    items.filter((x) => x.type === type).reduce((a, x) => a + x.amount, 0);
  // 달력은 아래 목록 필터와 상관없이 그달의 지출·수입·예정을 모두 날짜별로 보여준다. 위 지출 합계에는 예정을 넣지 않는다.
  // 필터를 넘길 때마다 달력·세 목록을 다시 그리지 않게 같은 값이면 그대로 둔다
  const daily = useMemo(() => dayAmounts(items, plans, txDate), [items, plans]);
  const openDay = useCallback((date: string) => {
    if (date > seoulDate()) {
      router.push({ pathname: "/scheduled-expenses", params: { date } });
    } else setSelected(current => current === date ? undefined : date);
  }, []);
  const day = selected?.startsWith(from.slice(0, 7)) ? selected : undefined;
  const visibleItems = useMemo(() => day ? items.filter(tx => txDate(tx) === day) : items, [day, items]);
  const visiblePlans = useMemo(() => day ? plans.filter(p => p.date === day) : plans, [day, plans]);
  return (
    <View style={{ flex: 1 }}>
      <Screen scrollRef={scroll} onScroll={onScroll} accessibilityLabel="내역 내용">
        {reviewCount > 0 && (
          <Pressable accessibilityRole="button" onPress={() => router.push("/payment-notifications")}>
            <Card><T weight="800">확인할 결제 알림 {reviewCount}건 보기 ›</T></Card>
          </Pressable>
        )}
        <Card style={{ paddingTop: 8, gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <MonthStep step={-1} onPress={() => setOffset((x) => x - 1)} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${month.getUTCFullYear()}년 ${month.getUTCMonth() + 1}월, 월 선택하기`}
              onPress={() => setPicking(true)}
              hitSlop={8}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <T weight="800">
                {month.getUTCFullYear()}년 {month.getUTCMonth() + 1}월
              </T>
            </Pressable>
            <MonthStep step={1} onPress={() => setOffset((x) => x + 1)} />
          </View>
          <View
            style={{
              flexDirection: "row",
              backgroundColor: colors.bg,
              borderRadius: 16,
              paddingVertical: 14,
            }}
          >
            {["EXPENSE", "INCOME"].map((type) => (
              <View key={type} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <T size={12}>{type === "EXPENSE" ? "지출" : "수입"}</T>
                <T
                  size={18}
                  weight="800"
                  color={type === "INCOME" ? colors.brand : colors.text}
                >
                  {money(total(type))}원
                </T>
              </View>
            ))}
          </View>
          <MonthCalendar
            year={month.getUTCFullYear()}
            month={month.getUTCMonth() + 1}
            today={seoulDate()}
            totals={daily}
            selected={day}
            allowFuture={extensions.available}
            onSelect={openDay}
          />
        </Card>
        {day && (
          <Card style={{ gap: 8 }}>
            <T weight="800">{day} 내역</T>
            <T>수입 {money(daily.get(day)?.income ?? 0)}원 · 지출 {money(daily.get(day)?.expense ?? 0)}원</T>
            <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => setSelected(undefined)}>
                <T>월 전체 보기</T>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => router.push({
                pathname: "/transactions/new", params: { date: day },
              })}>
                <T weight="800" color={colors.brand}>+ 이 날짜에 기록</T>
              </Pressable>
            </View>
          </Card>
        )}
        <MonthPickerSheet
          visible={picking}
          offset={offset}
          onClose={() => setPicking(false)}
          onPick={(value) => {
            setOffset(value);
            setPicking(false);
          }}
        />
        <Segment
          animated
          items={[
            { key: "ALL", label: "전체" },
            { key: "EXPENSE", label: "지출" },
            { key: "INCOME", label: "수입" },
          ]}
          value={filter}
          onChange={chooseFilter}
        />
        <ErrorNotice error={error} retry={retry} />
        {loading && !displayData && <Loading />}
        {displayData && !error && (
          <View
            onLayout={(event) => setPagerWidth(event.nativeEvent.layout.width)}
          >
            {pagerWidth > 0 && (
              <ScrollView
                ref={pager}
                accessibilityLabel="거래 종류별 목록"
                horizontal
                pagingEnabled
                snapToInterval={pagerWidth}
                decelerationRate="fast"
                showsHorizontalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(event) => {
                  const index = Math.round(
                    event.nativeEvent.contentOffset.x / pagerWidth,
                  );
                  if (FILTERS[index] && FILTERS[index] !== filter)
                    setFilter(FILTERS[index]);
                }}
                onPointerDown={
                  Platform.OS === "web"
                    ? (event) => {
                        if (event.nativeEvent.pointerType === "mouse")
                          mouseStart.current = event.nativeEvent.pageX;
                      }
                    : undefined
                }
                onPointerUp={
                  Platform.OS === "web"
                    ? (event) => {
                        const start = mouseStart.current;
                        mouseStart.current = null;
                        if (start === null) return;
                        const direction = start - event.nativeEvent.pageX;
                        if (Math.abs(direction) < 48) return;
                        const next =
                          FILTERS[
                            FILTERS.indexOf(filter) + (direction > 0 ? 1 : -1)
                          ];
                        if (next) chooseFilter(next);
                      }
                    : undefined
                }
                onPointerCancel={() => {
                  mouseStart.current = null;
                }}
                style={
                  Platform.OS === "web"
                    ? ({ scrollSnapType: "x mandatory" } as object)
                    : undefined
                }
              >
                {FILTERS.map((type) => (
                  <View
                    key={type}
                    testID={`transaction-page-${type}`}
                    aria-hidden={filter !== type}
                    importantForAccessibility={
                      filter === type ? "auto" : "no-hide-descendants"
                    }
                    style={{
                      width: pagerWidth,
                      ...(Platform.OS === "web"
                        ? ({ scrollSnapAlign: "start" } as object)
                        : {}),
                    }}
                  >
                    <TransactionList items={visibleItems} plans={visiblePlans} filter={type} />
                  </View>
                ))}
              </ScrollView>
            )}
            {!loading && <CsvActions items={items} month={from.slice(0, 7)} />}
          </View>
        )}
        {/* 끝까지 내려도 [맨 위로]가 마지막 줄·CSV 버튼을 가리지 않게 그만큼 비워 둔다 */}
        <View style={{ height: TOP_BUTTON_SPACE }} />
      </Screen>
      {showTop && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="맨 위로"
          onPress={scrollTop}
          hitSlop={6}
          style={({ pressed }) => [
            styles.top,
            floating,
            pressTransition,
            pressed && styles.topPressed,
          ]}
        >
          <Ionicons name="arrow-up" size={24} color={colors.brand} />
        </Pressable>
      )}
    </View>
  );
}

const TOP_BUTTON_SIZE = 48;
const TOP_BUTTON_GAP = 16;
/** Screen 아래 여백 48·칸 사이 12에 더해, 끝에서 버튼(아래 16 + 48) 위로 12 이상 비게 한다 */
const TOP_BUTTON_SPACE = 20;

const styles = StyleSheet.create({
  // 화면 영역은 하단 탭 바 위에서 끝나므로 bottom만 주면 탭 바·+ 버튼과 겹치지 않는다
  top: {
    position: "absolute",
    right: TOP_BUTTON_GAP,
    bottom: TOP_BUTTON_GAP,
    width: TOP_BUTTON_SIZE,
    height: TOP_BUTTON_SIZE,
    borderRadius: TOP_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  topPressed: {
    transform: [{ scale: 0.94 }],
    backgroundColor: colors.sunken,
  },
});

const NO_TRANSACTIONS: Transaction[] = [];
const NO_PLANS: ScheduledExpense[] = [];

/** 한 쪽(전체·지출·수입) 목록. 쪽마다 filter가 고정이라 다른 쪽으로 넘겨도 다시 그리지 않는다 */
const TransactionList = memo(function TransactionList({
  items,
  plans,
  filter,
}: {
  items: Transaction[];
  plans: ScheduledExpense[];
  filter: Filter;
}) {
  const groups = historyGroups(items, plans, filter, txDate);
  return (
    <Card style={{ paddingVertical: 8 }}>
      {groups.length === 0 && (
        <View style={{ paddingVertical: 20, gap: 12, alignItems: "center" }}>
          <T style={{ textAlign: "center" }}>거래내역이 없어요</T>
          {/* 처음 쓰는 사람이 아래 + 버튼을 찾지 않아도 바로 기록하게 한다 */}
          {filter === "ALL" && (
            <Button
              label="거래 기록하기"
              variant="soft"
              icon="add"
              style={{ alignSelf: "stretch" }}
              onPress={() => router.push("/transactions/new")}
            />
          )}
        </View>
      )}
      {groups.map(([date, list], i) => (
        <View
          key={date}
          style={
            i > 0 && {
              borderTopWidth: 1,
              borderTopColor: colors.line,
              marginTop: 6,
            }
          }
        >
          <T
            size={13}
            weight="700"
            style={{ paddingTop: 14, paddingBottom: 6 }}
          >
            {date === seoulDate() ? "오늘" : date}
          </T>
          {list.map((row) =>
            row.kind === "planned" ? (
              <PlannedRow key={`planned-${row.item.id}`} plan={row.item} />
            ) : (
              <TxRow key={row.item.id} t={row.item} />
            ),
          )}
        </View>
      ))}
    </Card>
  );
});

function TxRow({ t }: { t: Transaction }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t.title}, ${money(t.amount)}원, 상세 보기`}
      onPress={() => router.push(`/transactions/${t.id}`)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: categoryOf(t).color + "1F",
        }}
      >
        <CategoryIcon icon={categoryOf(t).icon} color={categoryOf(t).color} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T weight="600" numberOfLines={1}>
          {t.title}
        </T>
        <T size={12} color={colors.textMuted}>
          {categoryOf(t).name}
        </T>
      </View>
      <T weight="700" color={t.type === "INCOME" ? colors.brand : colors.text}>
        {t.type === "INCOME" ? "+" : "-"}
        {money(t.amount)}원
      </T>
    </Pressable>
  );
}

/** 예정 지출 한 줄. 실제 거래와 구분되게 "예정" 표시를 붙이고, 누르면 그 예정의 상세(수정·삭제) 화면으로 간다 */
function PlannedRow({ plan }: { plan: ScheduledExpense }) {
  const category = categoryOf(plan);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`예정, ${plan.title}, ${money(plan.amount)}원, 예정 지출 보기`}
      onPress={() => router.push(scheduledDetailHref(plan))}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: category.color + "1F",
        }}
      >
        <CategoryIcon icon={category.icon} color={category.color} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              backgroundColor: colors.warnSoft,
              borderRadius: 6,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            <T size={11} weight="700" color={colors.warn}>
              예정
            </T>
          </View>
          <T weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {plan.title}
          </T>
        </View>
        <T size={12} color={colors.textMuted}>
          {category.name}
        </T>
      </View>
      <T weight="700" color={colors.textMuted}>
        -{money(plan.amount)}원
      </T>
    </Pressable>
  );
}
function MonthStep({ step, onPress }: { step: -1 | 1; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={step < 0 ? "이전 달" : "다음 달"}
      onPress={onPress}
      hitSlop={6}
      style={{
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Ionicons
        name={step < 0 ? "chevron-back" : "chevron-forward"}
        size={22}
        color={colors.brandDark}
      />
    </Pressable>
  );
}

/** 월 선택에 보여 줄 달 수(이번 달부터 거꾸로) */
export const MONTH_PICKER_COUNT = 36;

/** "YYYY-MM"(서울 이번 달) 기준으로 이번 달부터 거꾸로 count개: offset 0, -1, -2… */
export function pickerMonths(today: string, count = MONTH_PICKER_COUNT) {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return {
      offset: -i,
      label: `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월`,
    };
  });
}

/** 내역 위 "2026년 11월"을 누르면 아래에서 올라오는 월 선택 창. 이번 달이 맨 위, 아래로 지난 달 */
function MonthPickerSheet({
  visible,
  offset,
  onClose,
  onPick,
}: {
  visible: boolean;
  offset: number;
  onClose: () => void;
  onPick: (offset: number) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="월 선택하기">
      <ScrollView style={{ maxHeight: 420 }}>
        {pickerMonths(seoulDate()).map((item) => {
          const on = item.offset === offset;
          return (
            <Pressable
              key={item.offset}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(item.offset)}
              style={{
                paddingVertical: 14,
                paddingHorizontal: 8,
                borderRadius: 12,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                backgroundColor: on ? colors.bg : "transparent",
              }}
            >
              <T
                size={16}
                weight={on ? "800" : "500"}
                color={on ? colors.brand : colors.text}
              >
                {item.label}
              </T>
              {on && (
                <Ionicons name="checkmark" size={20} color={colors.brand} />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}
