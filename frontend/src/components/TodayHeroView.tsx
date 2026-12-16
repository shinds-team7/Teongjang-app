import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, View } from "react-native";
import { T, useRollingNumber } from "./ui";
import { colors } from "@/theme";
import { DOW, won } from "@/utils/format";
import { styles } from "./HomeStyles";
export type HeroSummary = {
  todayAvailable: number;
  todaySpent: number;
  dailyBudget: number;
};
export function TodayHeroView({
  today,
  summary: s,
  onDetails,
  onTransactions,
  onOverHelp,
  footerCaption,
}: {
  today: Date;
  summary: HeroSummary;
  onDetails: () => void;
  onTransactions: () => void;
  onOverHelp?: () => void;
  footerCaption: string;
}) {
  const over = s.todayAvailable < 0;
  const empty = s.todayAvailable <= 0;
  // Small text goes solid white on the navy panel.
  const sub = empty ? colors.onBrand : colors.onBrandSub;
  // Overspending shows as a negative amount, so the number itself says how much went over.
  const shown = useRollingNumber(s.todayAvailable);
  return (
    <View
      accessibilityLabel="오늘 예산 카드"
      style={[styles.hero, empty && styles.heroEmpty]}
    >
      <View style={styles.heroTop}>
        <T size={15} weight="700" color={colors.onBrand}>
          오늘 쓸 수 있는 돈
        </T>
        <T size={13} weight="500" color={sub}>
          {today.getMonth() + 1}월 {today.getDate()}일 {DOW[today.getDay()]}요일
        </T>
      </View>

      <T
        size={38}
        weight="800"
        color={colors.onBrand}
        num
        style={{ marginTop: 4, lineHeight: 44 }}
        accessibilityLiveRegion="polite"
        accessibilityLabel={`오늘 쓸 수 있는 돈 ${won(s.todayAvailable)}원`}
      >
        {won(shown)}
        <T size={22} weight="700" color={colors.onBrand}>
          {" "}
          원
        </T>
      </T>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="오늘 지출과 거래내역 보기"
        accessibilityValue={{ text: "오늘 지출 " + won(s.todaySpent) + "원, 하루 예산 " + won(s.dailyBudget) + "원" }}
        onPress={onTransactions}
        style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}
      >
        <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
          <T size={13} weight="700" color={colors.onBrand} num>오늘 지출 {won(s.todaySpent)}원</T>
          <T size={13} color={sub} num>하루 예산 {won(s.dailyBudget)}원</T>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.onBrand} />
      </Pressable>
      <T size={11} color={sub} style={{ marginBottom: 6 }}>입력한 잔액과 기록 기준 추정</T>

      {empty && (
        <View
          style={[
            styles.heroChip,
            { flexDirection: "row", alignItems: "center", gap: 8 },
          ]}
        >
          <T size={11} weight="700" color={colors.onBrand}>
            {over ? "오늘 예산을 넘었어요" : "오늘 예산을 다 썼어요"}
          </T>
          {over && onOverHelp && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="오늘 예산 초과 도움말"
              hitSlop={12}
              onPress={onOverHelp}
            >
              <Ionicons
                name="help-circle-outline"
                size={18}
                color={colors.onBrand}
              />
            </Pressable>
          )}
        </View>
      )}

      <Pressable
        style={({ pressed }) => [styles.heroFoot, pressed && { opacity: 0.7 }]}
        onPress={onDetails}
        accessibilityRole="button"
        accessibilityLabel="계산 근거 보기"
      >
        <T size={12} color={sub} numberOfLines={1} style={{ flex: 1 }} num>
          {footerCaption}
        </T>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <T size={12} weight="700" color={colors.onBrand}>
            계산 근거
          </T>
          <Ionicons name="chevron-forward" size={14} color={colors.onBrand} />
        </View>
      </Pressable>
    </View>
  );
}
