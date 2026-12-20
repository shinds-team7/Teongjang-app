import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, View } from "react-native";
import { T, useRollingNumber } from "./ui";
import { colors } from "@/theme";
import { won } from "@/utils/format";
import { styles } from "./HomeStyles";
export function TodayHeroView({
  todayAvailable,
  onDetails,
}: {
  todayAvailable: number;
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
      </View>

      <T
        size={38}
        weight="800"
        color={colors.onBrand}
        num
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        style={{ marginTop: 12, lineHeight: 46 }}
        accessibilityLiveRegion="polite"
        accessibilityLabel={`오늘 쓸 수 있는 돈 ${won(todayAvailable)}원`}
      >
        {won(shown)}
        <T size={22} weight="700" color={colors.onBrand}>
          {" "}
          원
        </T>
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
  );
}
