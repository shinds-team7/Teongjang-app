import Ionicons from "@expo/vector-icons/Ionicons";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, noOutline } from "@/theme";
import { COMPOSER_HINT } from "./model";
import { styles } from "./styles";

/**
 * 키보드가 입력창을 가리지 않게 한다.
 * Android는 키보드 상단과 실제 대화방 하단이 겹치는 만큼만 올린다.
 * 전체 키보드 높이를 빼면 이미 줄어든 창·안전영역에서 중복 보정될 수 있다.
 */
export function KeyboardFrame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [kb, setKb] = useState(0);
  const frame = useRef<View>(null);
  const keyboardTop = useRef<number | null>(null);
  const measureOverlap = useCallback(() => {
    const top = keyboardTop.current;
    if (top === null) return;
    frame.current?.measureInWindow((_x, y, _width, height) => {
      if (keyboardTop.current === top) setKb(Math.max(0, y + height - top));
    });
  }, []);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      measureOverlap();
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      keyboardTop.current = null;
      setKb(0);
    });
    // 메뉴에서 입력한 채 대화로 넘어와 키보드가 이미 떠 있어도 보정한다.
    keyboardTop.current = Keyboard.metrics()?.screenY ?? null;
    measureOverlap();
    return () => {
      keyboardTop.current = null;
      show.remove();
      hide.remove();
    };
  }, [measureOverlap]);
  if (Platform.OS === "android") {
    return (
      <View
        ref={frame}
        collapsable={false}
        onLayout={measureOverlap}
        style={[styles.root, { paddingBottom: kb }]}
      >
        {children}
      </View>
    );
  }
  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "web" ? undefined : "padding"}
      keyboardVerticalOffset={insets.top}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

export function Composer({
  hint = COMPOSER_HINT,
  initial,
  busy,
  onStop,
  onSend,
}: {
  hint?: string;
  initial?: string;
  busy?: boolean;
  onStop?: () => void;
  onSend: (text: string) => void;
}) {
  const [draft, setDraft] = useState(initial ?? "");
  const ready = !!draft.trim() && !busy;
  const stop = busy ? onStop : undefined;
  const enabled = ready || !!stop;
  const send = () => {
    if (!ready) return;
    onSend(draft.trim());
    setDraft("");
  };
  return (
    <View style={{ flexShrink: 0 }}>
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel="AI 메이트에게 질문"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={send}
          placeholder={hint}
          placeholderTextColor={colors.placeholder}
          maxLength={1000}
          style={[styles.input, noOutline]}
          returnKeyType="send"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={stop ? "멈추기" : "보내기"}
          accessibilityState={{ disabled: !enabled }}
          onPress={stop ?? send}
          disabled={!enabled}
          style={[
            styles.send,
            { backgroundColor: enabled ? colors.brand : "#A9C3FF" },
          ]}
        >
          <Ionicons name={stop ? "stop" : "arrow-up"} size={20} color={colors.onBrand} />
        </Pressable>
      </View>
    </View>
  );
}
