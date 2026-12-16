import { Platform, Pressable, Share, StyleSheet, View } from "react-native";
import { Button, Sheet, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { colors, radius } from "@/theme";
import {
  imageImportSupported,
  useImageImport,
} from "./receiptImport/useImageImport";

export type EntryMode = "quick" | "paste";

/**
 * 새 거래 입력 화면 위쪽의 빠른 입력 칩. 한 줄 입력·문자 붙여넣기는 이 화면 안에서 펼치고,
 * 스크린샷은 검토 화면으로 바꿔 열고, 음성 입력은 두지 않는다(AI 메이트 입력창에만 있다).
 */
export function EntryShortcuts({
  mode,
  onToggle,
}: {
  mode?: EntryMode;
  onToggle: (mode: EntryMode) => void;
}) {
  const imageImport = useImageImport({ replace: true });
  const toast = useToast();
  const screenshot = Platform.OS !== "ios";
  return (
    <>
      <View style={styles.row}>
        <Chip
          label="한 줄 입력"
          on={mode === "quick"}
          onPress={() => onToggle("quick")}
        />
        <Chip
          label="문자 붙여넣기"
          on={mode === "paste"}
          onPress={() => onToggle("paste")}
        />
        {screenshot && (
          <Chip
            label="스크린샷"
            accessibilityLabel="결제내역 스크린샷 등록"
            disabled={!imageImportSupported || imageImport.busy}
            onPress={() => imageImport.start()}
          />
        )}
      </View>
      {screenshot && !imageImportSupported && (
        <T size={12} color={colors.textMuted}>
          스크린샷 등록은 Android 앱에서 쓸 수 있어요
        </T>
      )}
      <Sheet
        visible={!!imageImport.error}
        onClose={imageImport.clearError}
        title="이미지를 읽지 못했어요"
      >
        <View style={{ gap: 10 }}>
          <T>{imageImport.error}</T>
          {imageImport.diagnostic && (
            <>
              <T size={12} selectable>
                {imageImport.diagnostic.summary}
              </T>
              <Button
                label="문제 확인 정보 공유"
                variant="soft"
                onPress={() => {
                  const message = imageImport.diagnostic?.detail;
                  if (message)
                    Share.share({ message }).catch(() =>
                      toast("확인 정보를 공유하지 못했어요"),
                    );
                }}
              />
              <T size={12}>
                사진·이름·거래 금액은 제외하고 글자 배치와 확인 코드만 공유해요
              </T>
            </>
          )}
          <Button label="확인" onPress={imageImport.clearError} />
        </View>
      </Sheet>
    </>
  );
}

function Chip({
  label,
  accessibilityLabel,
  on,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const tint = disabled ? colors.textFaint : on ? colors.brand : colors.textSub;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, expanded: on }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        on && styles.chipOn,
        pressed && !disabled && { opacity: 0.7 },
      ]}
    >
      <T size={13} weight="700" color={tint}>
        {label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 40,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  chipOn: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
});
