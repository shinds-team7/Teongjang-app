import Ionicons from "@expo/vector-icons/Ionicons";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { LEVELS } from "@/components/LevelIcon";
import { T } from "@/components/ui";
import { characterLevel } from "@/local/budget";
import { colors, radius } from "@/theme";

const faces = [
  require("../../assets/levels/cat-miner-icon.png"),
  require("../../assets/levels/cat-farmer-icon.png"),
  require("../../assets/levels/cat-trader-icon.png"),
  require("../../assets/levels/cat-knight-icon.png"),
  require("../../assets/levels/cat-noble-icon.png"),
  require("../../assets/levels/cat-king-icon.png"),
];
const ticks = ["-100", "-50", "0", "+50", "+100"];

export function LevelGuide({ points, peakLevel }: { points: number; peakLevel: number }) {
  const current = characterLevel(points);
  return (
    <View style={{ gap: 20, paddingVertical: 6 }}>
      <View style={{ gap: 9 }}>
        <View style={styles.row}>
          <T size={14} weight="700" color={colors.danger}>하루 예산을 넘기면</T>
          <T size={14} weight="700" color={colors.positive}>하루 예산을 지키면</T>
        </View>
        <View style={{ paddingHorizontal: 15 }}>
          <Svg width="100%" height={12}>
            <Defs>
              <LinearGradient id="score" x1="0%" y1="0%" x2="100%" y2="0%">
                <Stop offset="0%" stopColor="#E33C42" />
                <Stop offset="25%" stopColor="#F78B55" />
                <Stop offset="50%" stopColor="#F6D567" />
                <Stop offset="75%" stopColor="#80CA85" />
                <Stop offset="100%" stopColor="#039861" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height={12} rx={6} fill="url(#score)" />
          </Svg>
        </View>
        <View style={styles.row}>
          {ticks.map((tick, i) => (
            <T key={tick} size={13} num weight="700" style={{ width: 36, textAlign: "center" }}
              color={i < 2 ? colors.danger : i > 2 ? colors.positive : colors.textSub}>{tick}</T>
          ))}
        </View>
      </View>
      <View style={styles.row}>
        <T weight="700">{LEVELS[current].name} · {points}점</T>
        <T size={13} color={colors.textSub}>출석 +10점 포함 하루 최대 100점</T>
      </View>
      <View style={{ gap: 10 }}>
        {[[1, 2, 3], [4, 5, 6]].map(row => (
          <View key={row[0]} style={{ flexDirection: "row", gap: 10 }}>
            {row.map(n => {
              const locked = n > peakLevel;
              const { name, range } = LEVELS[n];
              return (
                <View key={n} style={[styles.card, n === current && styles.current]} accessible
                  accessibilityLabel={`${name}, ${range}${locked ? ", 잠김" : n === current ? ", 현재 등급" : ", 달성"}`}>
                  <View style={[styles.portrait, locked && { backgroundColor: "#8993a5" }]}>
                    <Image source={faces[n - 1]} tintColor={locked ? "#fff" : undefined}
                      resizeMode="contain" style={{ width: "100%", height: "100%" }} />
                    {locked && <View style={[StyleSheet.absoluteFill, styles.shade]}>
                      <Ionicons name="lock-closed" size={19} color="#fff" />
                    </View>}
                  </View>
                  <T size={14} weight="700" color={n === current ? colors.positive : colors.text}>{name}</T>
                  <T size={12} num color={colors.textMuted}>{range}</T>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" },
  card: { flex: 1, gap: 4, padding: 6, paddingBottom: 10, alignItems: "center", borderWidth: 2,
    borderColor: "transparent", backgroundColor: colors.sunken, borderRadius: radius.soft },
  current: { borderColor: colors.positive, backgroundColor: colors.positiveSoft },
  portrait: { width: "100%", height: 72, overflow: "hidden", borderRadius: radius.sm },
  shade: { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(16,24,40,0.55)" },
});
