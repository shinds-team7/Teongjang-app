import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, View } from "react-native";
import { T, useRollingNumber } from "./ui";
import { colors } from "@/theme";
import { won } from "@/utils/format";
import { styles } from "./HomeStyles";
export function TodayHeroView({
  todayAvailable, weekAvailable, remaining, onWeek,
  onDetails,
}: {
  todayAvailable: number;
  weekAvailable: number;
  remaining: number;
  onWeek: () => void;
  onDetails: () => void;
}) {
  const shown = useRollingNumber(todayAvailable);
  return (
    <View
      accessibilityLabel="오늘 예산 카드"
      style={[styles.hero, todayAvailable <= 0 && styles.heroEmpty]}
    >
      <View style={styles.heroTop}>
        <T size={15} weight="700" color={colors.onBrand}>
          오늘 쓸 수 있는 돈
        </T>
        <Pressable
          style={({ pressed }) => [styles.heroDetails, pressed && { opacity: 0.7 }]}
          onPress={onDetails}
          accessibilityRole="button"
          accessibilityLabel="계산 근거 보기"
        >
          <View style={styles.heroChip}>
            <T size={13} weight="700" color={colors.onBrand}>
              계산 근거
            </T>
            <Ionicons name="help-circle-outline" size={18} color={colors.onBrand} />
          </View>
        </Pressable>
      </View>

      <T
        size={38}
        weight="800"
        color={colors.onBrand}
        num
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        style={{ marginTop: 0, lineHeight: 46 }}
        accessibilityLiveRegion="polite"
        accessibilityLabel={`오늘 쓸 수 있는 돈 ${won(todayAvailable)}원`}
      >
        {won(shown)}
        <T size={22} weight="700" color={colors.onBrand}>
          {" "}
          원
        </T>
      </T>

      <View style={styles.heroFoot}>
        <Pressable style={{ flex: 1, minHeight: 44 }} accessibilityRole="button"
          accessibilityLabel="이번 주 일별 지출 내역 보기" onPress={onWeek}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <T size={12} color={colors.onBrandSub}>이번 주 쓸 수 있는 돈</T>
            <Ionicons name="chevron-forward" size={13} color={colors.onBrandSub} />
          </View>
          <T size={15} num numberOfLines={1} adjustsFontSizeToFit color={colors.onBrand}>{won(weekAvailable)}원</T>
        </Pressable>
        <View style={{ flex: 1, minHeight: 44, borderLeftWidth: 1, borderColor: "rgba(255,255,255,0.24)", paddingLeft: 12 }}>
          <T size={12} color={colors.onBrandSub}>다음 수입일까지</T>
          <T size={15} num numberOfLines={1} adjustsFontSizeToFit color={colors.onBrand}>{won(remaining)}원</T>
        </View>
      </View>
    </View>
  );
}
