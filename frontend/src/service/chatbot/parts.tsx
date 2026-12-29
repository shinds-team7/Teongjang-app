import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState, type ReactNode } from "react";
import {
  type ViewStyle,
  Animated,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, {
  Defs,
  Ellipse,
  RadialGradient,
  Stop,
} from "react-native-svg";
import { Button, T } from "@/components/ui";
import { colors, floating, pressTransition, space, type } from "@/theme";
import { KeyboardFrame, Composer } from "./Composer";
import { mateImg, type MateId, mates, profile, type TopicId, topics } from "./model";
import { styles } from "./styles";

/** 캐릭터 뒤의 메이트별로 다른 빛. */
function Hero({ mate, compact = false }: { mate: MateId; compact?: boolean }) {
  const { tint } = profile(mate);
  return (
    <View style={[styles.hero, compact && styles.menuHero]}>
      <Svg
        style={StyleSheet.absoluteFill}
        viewBox="0 0 300 200"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="55%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={tint} stopOpacity="0.95" />
            <Stop offset="0.6" stopColor={tint} stopOpacity="0.6" />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="150" cy="110" rx="150" ry="95" fill="url(#glow)" />
      </Svg>
      <Image
        source={mateImg[mate]}
        style={[styles.heroImg, compact && styles.menuHeroImg]}
        accessibilityLabel="AI 메이트 캐릭터"
      />
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="뒤로 가기"
      onPress={onPress}
      hitSlop={10}
      style={styles.backBtn}
    >
      <Ionicons name="chevron-back" size={24} color={colors.text} />
    </Pressable>
  );
}

/** 선택·메뉴·대화 공통 헤더. 세 화면이 같은 헤더를 써서 가운데만 바뀌는 한 대화방처럼 보인다. 설정 버튼이 없으면 자리만 둬 제목을 가운데에 맞춘다. */
export function RoomHeader({
  mate,
  onBack,
  onSettings,
  report,
}: {
  onBack: () => void;
  mate?: MateId;
  onSettings?: () => void;
  /** AI 답변 신고(대화 화면). 신고할 답변이 없으면 disabled */
  report?: { onPress: () => void; disabled: boolean };
}) {
  return (
    <View style={styles.roomHeader}>
      <BackButton onPress={onBack} />
      {/* 오른쪽 버튼이 둘이면 왼쪽에도 자리를 둬 제목을 가운데에 맞춘다 */}
      {report && <View style={styles.backBtn} />}
      <T size={17} weight="800" style={[styles.center, { flex: 1 }]}>
        {mate ? profile(mate).name + " · " + profile(mate).desc : "AI 메이트"}
      </T>
      {report && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="AI 답변 신고"
          accessibilityState={{ disabled: report.disabled }}
          disabled={report.disabled}
          onPress={report.onPress}
          hitSlop={10}
          style={[styles.backBtn, report.disabled && { opacity: 0.35 }]}
        >
          <Ionicons name="flag-outline" size={22} color={colors.text} />
        </Pressable>
      )}
      {onSettings && mate ? (
        <SettingsButton mate={mate} onPress={onSettings} />
      ) : (
        <View style={styles.backBtn} />
      )}
    </View>
  );
}

/** 선택·메뉴·대화의 가운데 내용이 바뀔 때 살짝 올라오며 나타나게 한다. */
export function EnterView({
  style,
  children,
}: {
  style?: ViewStyle;
  children: ReactNode;
}) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration: 260,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [v]);
  const translateY = v.interpolate({
    inputRange: [0, 1],
    outputRange: [12, 0],
  });
  return (
    <Animated.View
      style={[
        { flex: 1, minHeight: 0, opacity: v, transform: [{ translateY }] },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** 메이트 스타일 선택을 연다(대화 화면 오른쪽 위). */
function SettingsButton({ mate, onPress }: { mate: MateId; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="메이트 스타일 바꾸기"
      onPress={onPress}
      hitSlop={10}
      style={styles.backBtn}
    >
      <Image source={mateImg[mate]} style={{ width: 34, height: 34 }} />
    </Pressable>
  );
}

/** 1단계: 처음 한 번만 보이는 스타일 선택. 이후엔 고양이에서 들어온다. */
export function MateSelect({
  initial,
  onDone,
  onBack,
}: {
  initial: MateId;
  onDone: (m: MateId) => void;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState(initial);
  const current = profile(selected);
  return (
    <View style={styles.root}>
      <RoomHeader onBack={onBack} />
      <ScrollView contentContainerStyle={styles.selectContent} showsVerticalScrollIndicator={false}>
        <T size={24} weight="800" style={styles.center}>어떤 고양이와 함께할까요?</T>
        <View style={{ alignItems: "center", gap: 10 }}>
          <View style={{ borderRadius: 18, paddingVertical: 12, paddingHorizontal: 18, backgroundColor: current.tint }}>
            <T size={15} weight="700" color={current.ink} style={styles.center}>{current.example}</T>
          </View>
          <View style={{ width: "100%" }}><Hero mate={selected} /></View>
          <T size={26} weight="800">{current.name}</T>
          <T size={15} color={colors.textMuted}>{current.breed} · {current.desc}</T>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
          {mates.map(m => (
            <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={m.name + ", " + m.desc}
              accessibilityState={{ selected: selected === m.id }} onPress={() => setSelected(m.id)}
              style={({ pressed }) => [{ alignItems: "center", gap: 6 }, pressed && { opacity: 0.75 }]}>
              <View style={[styles.mateChoice, { backgroundColor: m.tint, borderColor: selected === m.id ? m.ink : "transparent" }]}>
                <Image source={mateImg[m.id]} resizeMode="contain" style={{ width: 50, height: 50 }} />
                {selected === m.id && <View style={[styles.choiceCheck, { backgroundColor: m.ink }]}>
                  <Ionicons name="checkmark" size={14} color="#fff" />
                </View>}
              </View>
              <T weight="700" color={selected === m.id ? m.ink : colors.textMuted}>{m.name}</T>
            </Pressable>
          ))}
        </View>
        <Button style={{ backgroundColor: current.ink }} label={current.name + "와 함께하기"} onPress={() => onDone(selected)} />
      </ScrollView>
    </View>
  );
}

/** 2단계: {m.greeting} 메뉴 4개 + 자유 질문 입력. */
export function Menu({
  mate,
  initial,
  onBack,
  onSettings,
  onTopic,
  onSend,
}: {
  mate: MateId;
  initial?: string;
  onBack: () => void;
  onSettings: () => void;
  onTopic: (t: TopicId) => void;
  onSend: (text: string) => void;
}) {
  const m = profile(mate);
  const { height } = useWindowDimensions();
  const compact = height < 780;
  return (
    <KeyboardFrame>
      <RoomHeader onBack={onBack} />
      <EnterView>
        <ScrollView
          contentContainerStyle={[styles.menuContent, compact && styles.menuContentCompact]}
          showsVerticalScrollIndicator={false}
        >
          {/* 가운데 정렬로 감싸면 Hero가 이미지 폭으로 줄어 배경 빛이 잘린다 */}
          <View style={{ flexGrow: 1, justifyContent: "center", gap: space[2] }}>
            <Pressable accessibilityRole="button" accessibilityLabel="메이트 스타일 바꾸기" onPress={onSettings}>
              <Hero mate={mate} compact={compact} />
              <View style={[styles.modeBadge, { alignSelf: "center", backgroundColor: m.tint, flexDirection: "row", gap: 6 }]}>
                <T size={13} weight="700" color={m.ink}>{m.name} · {m.desc}</T>
                <Ionicons name="swap-horizontal" color={m.ink} size={16} />
              </View>
            </Pressable>
          </View>
          <View style={{ alignItems: "center", gap: space[2] }}>
            <T size={20} weight="800">
              {m.greeting}
            </T>
          </View>
          <View style={styles.grid}>
            {topics.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityLabel={t.title}
                onPress={() => onTopic(t.id)}
                style={({ pressed }) => [
                  styles.topic,
                  compact && styles.topicCompact,
                  pressTransition,
                  pressed && { transform: [{ scale: 0.97 }] },
                ]}
              >
                <View style={[styles.topicIcon, compact && styles.topicIconCompact]}>
                  <Ionicons name={t.icon} size={22} color={colors.brand} />
                </View>
                <T size={type.meta} weight="800" style={styles.center}>
                  {t.title}
                </T>
                <T
                  size={12}
                  color={colors.textMuted}
                  style={[styles.center, { lineHeight: 17 }]}
                >
                  {t.desc}
                </T>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </EnterView>
      <Composer hint={m.name + "에게 물어보기"} initial={initial} onSend={onSend} />
    </KeyboardFrame>
  );
}

/** 아직 없는 메뉴(약속 설정)를 누르면 띄운다. */
export function SoonModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.dim}>
        <View style={[styles.dialog, floating]} accessibilityViewIsModal>
          <T size={18} weight="700" accessibilityRole="header">
            기능 업데이트 예정이에요
          </T>
          <T size={14} color={colors.textSub} style={{ lineHeight: 21 }}>
            약속 설정은 다음 업데이트에서 만나 볼 수 있어요. 지금은 예산
            변경·지출 흐름·자유 질문을 이용해 주세요.
          </T>
          <Button label="확인" style={{ height: 48 }} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
