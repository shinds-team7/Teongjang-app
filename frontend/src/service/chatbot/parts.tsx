import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState, type ReactNode } from "react";
import {
  type ViewStyle,
  Animated,
  BackHandler,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { Button, T } from "@/components/ui";
import { colors, floating, pressTransition, space, type } from "@/theme";
import { CharacterVideo } from "../OutfitView";
import { KeyboardFrame, Composer } from "./Composer";
import { mateImg, type MateId, matePoster, mateVideo, profile, type TopicId, topics } from "./model";
import { styles } from "./styles";

export function CoachImage({ id, side, label }: { id: MateId; side: number; label?: string }) {
  return (
    <View style={[styles.coachTone, { width: side, height: side }]}>
      <Image source={mateImg[id]} resizeMode="contain" style={{ width: side, height: side }}
        accessibilityLabel={label} />
    </View>
  );
}

function Hero({ compact, active }: { compact: boolean; active: boolean }) {
  return (
    <View style={[styles.hero, compact && styles.menuHero]}>
      <CharacterVideo
        video={active ? mateVideo : null}
        poster={matePoster}
        surfaceType="textureView"
        style={compact ? styles.menuHeroImg : styles.heroImg}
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

/** 메뉴·대화 공통 헤더. 두 화면이 같은 헤더를 써서 가운데만 바뀌는 한 대화방처럼 보인다. 설정 버튼이 없으면 자리만 둬 제목을 가운데에 맞춘다. */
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
        {mate ? profile(mate).name : "AI 메이트"}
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

/** 메뉴·대화의 가운데 내용이 바뀔 때 살짝 올라오며 나타나게 한다. */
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
      <CoachImage id={mate} side={34} />
    </Pressable>
  );
}

const coachOrder: MateId[] = ["COACH", "ANALYST", "FRIEND"];
const traits: Record<MateId, string[]> = {
  COACH: ["솔직한", "핵심만 콕", "반말"],
  ANALYST: ["차분한", "숫자에 강한", "존댓말"],
  FRIEND: ["다정한", "공감하는", "반말"],
};

/** 아이콘은 미리보기만 바꾼다. 시작 버튼으로 확정하기 전에는 현재 대화의 말투를 유지한다. */
export function MatePicker({ mate, onPick, onClose }: {
  mate: MateId;
  onPick: (m: MateId) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(mate);
  const current = profile(selected);
  const { width, height } = useWindowDimensions();
  const side = Math.min(288, width * 0.72, Math.max(154, height * 0.34));
  const size = { width: side, height: side };
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  return (
    <View style={styles.root}>
      <View style={styles.roomHeader}><BackButton onPress={onClose} /></View>
      <ScrollView contentContainerStyle={styles.picker}>
        <T size={26} weight="800" accessibilityRole="header" style={styles.pickerTitle}>
          {"내 통장을 지켜줄\nAI 코치를 골라주세요"}
        </T>
        <View style={styles.pickerPreview}>
          {selected === "ANALYST" ? (
            <CharacterVideo video={mateVideo} poster={matePoster} style={size}
              surfaceType="textureView" accessibilityLabel="루카 코치" />
          ) : (
            <CoachImage id={selected} side={side} label={current.name + " 코치"} />
          )}
          <T size={24} weight="800">{current.name}</T>
          <View style={styles.traits}>
            {traits[selected].map((tag) => (
              <T key={tag} size={14} weight="600" color={colors.brandDark}>#{tag}</T>
            ))}
          </View>
        </View>
        <View style={styles.pickerRow}>
          {coachOrder.map((id) => {
            const m = profile(id);
            return (
              <Pressable key={id} accessibilityRole="button"
                accessibilityLabel={m.name + ", " + m.desc}
                accessibilityState={{ selected: selected === id }}
                onPress={() => setSelected(id)}
                style={({ pressed }) => [
                  styles.pickerItem,
                  { backgroundColor: m.tint, borderColor: selected === id ? colors.brand : "transparent" },
                  pressed && { opacity: 0.75 },
                ]}>
                <CoachImage id={id} side={54} />
              </Pressable>
            );
          })}
        </View>
        <Button label={current.name + " 코치와 시작하기"} onPress={() => onPick(selected)} />
      </ScrollView>
    </View>
  );
}

/** {m.greeting} 메뉴 4개 + 자유 질문 입력. */
export function Menu({
  active,
  mate,
  initial,
  onBack,
  onSettings,
  onTopic,
  onSend,
}: {
  mate: MateId;
  active: boolean;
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
          <View style={{ flexGrow: 1, justifyContent: "center", gap: space[2] }}>
            <Pressable accessibilityRole="button" accessibilityLabel="메이트 스타일 바꾸기" onPress={onSettings}>
              <Hero compact={compact} active={active} />
              <View style={[styles.modeBadge, { alignSelf: "center", backgroundColor: m.tint, flexDirection: "row", gap: 6 }]}>
                <T size={13} weight="700" color={m.ink}>{m.name}</T>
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
