import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@/theme";
import { useGuideTarget } from "./guideTargets";

type StageProps = {
  character: ReactNode;
  rank: ReactNode;
  coin: ReactNode;
  attendance: ReactNode;
  entry: ReactNode;
  children: ReactNode;
};

export function CharacterStage({ character, rank, coin, attendance, entry, children }: StageProps) {
  const charRef = useGuideTarget("character");
  const coinRef = useGuideTarget("coin");
  const rankRef = useGuideTarget("rank");
  const heroRef = useGuideTarget("hero");
  return (
    <View style={[styles.wrap, { backgroundColor: colors.stage }]}>
      <View style={styles.stage}>
        <View ref={charRef} collapsable={false} style={styles.char}>
          {character}
          <View ref={rankRef} collapsable={false} style={styles.rank}>{rank}</View>
          <View style={styles.actions}>
            {attendance}
            <View ref={coinRef} collapsable={false}>{coin}</View>
          </View>
        </View>
      </View>
      <View style={{ alignSelf: "stretch" }}>{entry}</View>
      <View ref={heroRef} collapsable={false} style={styles.heroSlot}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Screen 의 좌우·상단 여백(16)을 상쇄해 화면 폭을 꽉 채우고, 아래 항목 바로 위에서 끊는다(gap 12 상쇄)
  wrap: {
    marginHorizontal: -16,
    marginTop: -16,
    marginBottom: -12,
    paddingTop: 16,
    paddingBottom: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  heroSlot: { alignSelf: 'stretch', marginTop: 12 },
  // wrap 의 좌우 여백(16)을 상쇄해 화면 끝까지. 넓은 웹 화면에서는 640에서 멈춘다
  stage: { alignItems: 'center', marginHorizontal: -16, alignSelf: 'stretch' },
  rank: { position: "absolute", top: 12, left: 16 },
  actions: { position: "absolute", top: 12, right: 16, flexDirection: "row", gap: 10, alignItems: "center" },
  char: { width: "100%", maxWidth: 640, aspectRatio: 16 / 9 },
});
