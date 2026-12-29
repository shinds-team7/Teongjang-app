import { CoinIcon } from "@/components/CoinIcon";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
  Easing,
  Platform,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Button, Card, Screen, Sheet, T, useAnimValue, useReducedMotion } from "@/components/ui";
import { CharacterStage } from "@/components/CharacterStage";
import { characterLevel } from "@/local/budget";
import { AttendanceModal } from "./AttendanceModal";
import { QuickEntryField } from "./QuickEntryField";
import { LevelGuide } from "./LevelGuide";
import { FirstPaymentSetup } from "./paymentNotifications/PaymentSetup";
import { HomeGuide, useHomeGuide } from "./HomeGuide";
import { WeekExpensesSheet } from "./WeekExpensesSheet";
import { OutfitView } from "./OutfitView";
import { RewardModal } from "./RewardModal";
import { sessionGeneration } from "./api/client";
import { ackRewards, attend, checkIn, getOutfits } from "./coinApi";
import { levelName } from "@/components/LevelIcon";
import { TodayHeroView } from "@/components/TodayHeroView";
import { colors } from "@/theme";
import { SeedMoneyCard } from "./SeedMoneyCard";
import { DayBudgets } from "@/components/DayBudgets";
import { SwipePager } from "@/components/SwipePager";
import { useSeedReminderSetting } from "./reminderSetting";
import { cancelSeedReminder, scheduleSeedReminder } from "./seedReminder";
import { getSeedMoney } from "./budgetQueries";
import { ErrorNotice, Loading, money, useLoadedResource, useTodayBudget } from "./ui";
import type { CoinReward } from "./types";
import { publishWallet, useWallet } from "./wallet";
import { afterSplashHidden } from "./splashVisibility";
export function HomeScreen() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  const result = useTodayBudget();
  // Seed money is the hero's second page, swiped in from the right.
  const seed = useLoadedResource("getSeedMoney", getSeedMoney);
  const [basis, setBasis] = useState(false);
  const [splashHidden, setSplashHidden] = useState(false);
  useEffect(() => afterSplashHidden(() => setSplashHidden(true)), []);
  const [attendance, setAttendance] = useState(false);
  const [levelHelp, setLevelHelp] = useState(false);
  const outfits = useLoadedResource(levelHelp ? "rank-outfits" : null, getOutfits);
  const [week, setWeek] = useState(false);
  const [remind] = useSeedReminderSetting();
  const wallet = useWallet();
  const [rewards, setRewards] = useState<CoinReward[]>([]);
  const checking = useRef(false);
  // 첫 check-in이 끝나야 보상 안내을 띄울지 알 수 있다. 첫 홈 가이드는 그 뒤에 띄운다
  const [checkedIn, setCheckedIn] = useState(false);
  const guide = useHomeGuide();
  const homeScroll = useRef<ScrollView>(null);
  const scrollHomeTop = useCallback(() => {
    homeScroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  useFocusEffect(useCallback(() => {
    if (source !== "budget-notification") return;
    const frame = requestAnimationFrame(scrollHomeTop);
    return () => cancelAnimationFrame(frame);
  }, [source, scrollHomeTop]));
  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => {
      if (/^flexable:\/\/home(?:\?|$)/.test(url))
        requestAnimationFrame(scrollHomeTop);
    });
    return () => sub.remove();
  }, [scrollHomeTop]);
  const prepareGuide = useCallback(() => {
    homeScroll.current?.scrollTo({ y: 0, animated: false });
  }, []);
  // Opening or returning to the home runs check-in; the coin chip reads the wallet it returns.
  const runCheckIn = useCallback(() => {
    if (checking.current) return;
    checking.current = true;
    const generation = sessionGeneration();
    checkIn()
      .then(async (r) => {
        if (generation !== sessionGeneration()) return;
        // 출석분까지 확정한 잔액에서 예산 보너스만 굴려 올린다.
        const daily = await attend().catch(() => null);
        if (generation !== sessionGeneration()) return;
        publishWallet(daily?.wallet ?? r.wallet, generation);
        if (r.rewards.length) {
          setRewards((q) => [
            ...q,
            ...r.rewards.filter((x) => !q.some((y) => y.id === x.id)),
          ]);
        }
      })
      .catch(() => {})
      .finally(() => {
        checking.current = false;
        setCheckedIn(true);
      });
  }, []);
  useFocusEffect(runCheckIn);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") runCheckIn();
    });
    return () => sub.remove();
  }, [runCheckIn]);
  const focused = useIsFocused();
  const shownReward = rewards.find(r => r.reason !== "BUDGET_BONUS") ?? null;
  const bonus = rewards.find(r => r.reason === "BUDGET_BONUS");
  const ackReward = useCallback((reward: CoinReward) => {
    setRewards((q) => q.filter((x) => x.id !== reward.id));
    ackRewards([reward.id]).catch(() => {});
  }, []);
  const closeReward = () => {
    if (shownReward) ackReward(shownReward);
  };
  const s = result.data;
  const level = characterLevel(s?.characterPoints ?? 0);
  const nextPayday = s?.nextPayday;
  const upcoming = s?.dayPlans?.find(p => p.date > s.date && p.planned > 0);
  useEffect(() => {
    // 알림 예약이 실패해도 반영 창은 홈에서 뜨므로 조용히 넘긴다.
    if (!remind) cancelSeedReminder().catch(() => {});
    else if (nextPayday) scheduleSeedReminder(nextPayday).catch(() => {});
  }, [nextPayday, remind]);
  const hero = s && (
    <SwipePager>
      <TodayHeroView
        todayAvailable={s.todayAvailable}
        weekAvailable={s.weekAvailable}
        remaining={s.remaining}
        onWeek={() => setWeek(true)}
        onDetails={() => setBasis(true)}
      />
      {seed.data && (
        <SeedMoneyCard
          seed={seed.data}
          style={{ flex: 1 }}
          onChanged={() => {
            seed.retry();
            result.retry();
          }}
        />
      )}
    </SwipePager>
  );
  return (
    <View style={{ flex: 1 }}>
      <Screen scrollRef={homeScroll} accessibilityLabel="홈 내용">
        {result.loading && !s && <Loading />}
        <ErrorNotice error={result.error} retry={result.retry} />
        {s && (
          <>
            <CharacterStage
              character={
                // Android의 영상 뷰(네이티브)가 터치를 먹어 Pressable로 감싸면 눌러도 반응이 없었다.
                // 영상은 터치를 받지 않게 하고, 그 위에 투명한 Pressable을 따로 덮는다.
                <View style={{ flex: 1 }}>
                  <OutfitView
                    outfitId={wallet?.equippedOutfitId ?? null}
                    style={{ flex: 1 }}
                    accessibilityLabel={`${levelName(level)} 단계 캐릭터`}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${levelName(level)} 단계 캐릭터, 상점 열기`}
                    onPress={() => router.push("/customize")}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              }
              coin={<CoinChip balance={wallet?.balance ?? 0}
                bonus={splashHidden && focused && !shownReward && !guide.pending && !attendance ? bonus : undefined}
                onShown={ackReward} />}
              entry={<QuickEntryField />}
              rank={
                <Pressable accessibilityRole="button" accessibilityLabel={`${levelName(level)} 등급, 등급 안내 열기`}
                  onPress={() => setLevelHelp(true)} hitSlop={6} style={styles.coinChip}>
                  <Ionicons name="ribbon" size={17} color={colors.brand} />
                  <T size={14} weight="700">{levelName(level)}</T>
                  <Ionicons name="chevron-forward" size={12} color={colors.textSub} />
                </Pressable>
              }
              attendance={
                <Pressable accessibilityRole="button" accessibilityLabel="출석체크 열기"
                  onPress={() => setAttendance(true)} hitSlop={5}
                  style={[styles.coinChip, { paddingHorizontal: 9 }]}>
                  <Ionicons name="calendar-outline" size={19} color={colors.text} />
                </Pressable>
              }
            >
              {hero}
            </CharacterStage>
            {upcoming && (
              <Card onPress={() => router.push({ pathname: "/scheduled-expenses", params: { date: upcoming.date } })}
                accessibilityLabel="다가오는 예정 지출 보기">
                <T weight="700">{upcoming.date.slice(5).replace("-", "/")} 예정 지출 · {money(upcoming.planned)}원</T>
              </Card>
            )}
            <DayBudgets
              date={s.date}
              dayBudgets={s.dayBudgets}
              dayPlans={s.dayPlans}
              preset={s.dayPreset}
              onEdit={() => router.push("/budget/day-weights")}
            />
            {!s.hasTransactions && (
              <Card style={{ gap: 4 }}>
                <T weight="700">아직 기록한 거래가 없어요</T>
                <T size={13} color={colors.textMuted}>
                  위에 한 줄로 입력하거나 아래 + 버튼을 눌러 보세요
                </T>
              </Card>
            )}
            <Sheet
              visible={levelHelp}
              onClose={() => setLevelHelp(false)}
              title="등급 상승 조건 및 가이드"
            >
              <ScrollView>
                <LevelGuide points={s.characterPoints} peakLevel={Math.max(level, outfits.data?.peakLevel ?? level)} />
              </ScrollView>
            </Sheet>
            <WeekExpensesSheet
              visible={week}
              date={s.date}
              onClose={() => setWeek(false)}
            />
            <Sheet
              visible={basis}
              onClose={() => setBasis(false)}
              title="오늘 예산의 계산 근거"
            >
              <ScrollView contentContainerStyle={{ gap: 12 }}>
                {[
                  ["추정 잔액", s.estimatedBalance],
                  ["남겨둘 고정지출", s.reservedFixed],
                  ["카드 미결제액", s.cardUnpaid],
                  ["매달 저축할 돈", s.protectedTotal],
                  ["하루 예산", s.dailyBudget],
                  ["오늘 지출", s.todaySpent],
                  [`이번 주 쓴 돈 (남은 ${s.weekDaysLeft}일)`, s.weekSpent],
                ].map(([label, n]) => (
                  <View
                    key={label}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                    }}
                  >
                    <T>{label}</T>
                    <T weight="700">{money(Number(n))}원</T>
                  </View>
                ))}
                <T size={12} color={colors.textMuted} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#dce1eb", paddingTop: 10 }}>
                  입력한 잔액·기록 기준 추정으로, 실제 은행 잔액과 다를 수
                  있어요
                </T>
                <Button
                  label="예산 설정 수정"
                  onPress={() => {
                    setBasis(false);
                    router.push("/onboarding");
                  }}
                />
              </ScrollView>
            </Sheet>
          </>
        )}
      </Screen>
      <RewardModal reward={splashHidden ? shownReward : null} onClose={closeReward} />
      {attendance && <AttendanceModal visible onClose={() => setAttendance(false)} />}
      <FirstPaymentSetup ready={splashHidden && checkedIn && !shownReward && !guide.pending && !!s} />
      <HomeGuide
        onPrepare={prepareGuide}
        visible={
          splashHidden && guide.pending && checkedIn && !shownReward && !!s
        }
        onDone={guide.finish}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  coinChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.9)",
  },
});
/** Coin balance floating over the character video; it opens the coin history, where [모으기] is. */
function CoinChip({ balance, bonus, onShown }: {
  balance: number;
  bonus?: CoinReward;
  onShown: (reward: CoinReward) => void;
}) {
  const reduced = useReducedMotion();
  const progress = useAnimValue(0);
  const [amount, setAmount] = useState(0);
  useEffect(() => {
    if (!bonus || amount) return;
    const frame = requestAnimationFrame(() => {
      progress.setValue(0);
      setAmount(bonus.amount);
      onShown(bonus);
    });
    return () => cancelAnimationFrame(frame);
  }, [bonus, amount, onShown, progress]);

  useEffect(() => {
    if (!amount) return;
    const motion = Animated.timing(progress, {
      toValue: 1, duration: 1650, easing: Easing.linear, useNativeDriver: Platform.OS !== "web",
    });
    motion.start(({ finished }) => { if (finished) setAmount(0); });
    return () => motion.stop();
  }, [amount, progress]);

  const roll = !reduced ? Math.max(0, Math.min(amount, balance, 5)) : 0;
  const rowHeight = Math.ceil(19 * Math.max(1, useWindowDimensions().fontScale));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`보유 코인 ${money(balance)}개, 코인 내역 보기`}
      onPress={() => router.push("/coins/history")}
      hitSlop={8}
      style={styles.coinChip}
    >
      <CoinIcon />
      <View style={{ height: rowHeight, overflow: "hidden" }}>
        <Animated.View style={{ transform: [{ translateY: progress.interpolate({
          inputRange: [0, 0.12, 0.38, 0.62, 1],
          outputRange: [0, 0, -rowHeight * roll * 0.75, -rowHeight * roll, -rowHeight * roll],
        }) }] }}>
          {Array.from({ length: roll + 1 }, (_, i) => (
            <T key={i} size={14} weight="800" num
              style={{ height: rowHeight, lineHeight: 19, textAlign: "right" }}>{money(balance - roll + i)}</T>
          ))}
        </Animated.View>
      </View>
      {amount > 0 && (
        <Animated.View pointerEvents="none" style={{
          position: "absolute", right: -9, top: -16, borderRadius: 12, paddingHorizontal: 7,
          paddingVertical: 2, backgroundColor: "#FFD66A", borderWidth: 1, borderColor: "#FFFFFF",
          opacity: reduced ? 1 : progress.interpolate({ inputRange: [0, 0.1, 0.8, 1], outputRange: [0, 1, 1, 0] }),
          transform: [{ translateY: reduced ? 0 : progress.interpolate({
            inputRange: [0, 0.18, 0.3, 0.8, 1], outputRange: [10, -4, 0, 0, -9],
          }) }],
        }}>
          <T size={13} weight="800" color="#704000" num>+{amount}</T>
        </Animated.View>
      )}
    </Pressable>
  );
}
