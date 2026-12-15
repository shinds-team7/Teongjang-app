import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { ConfirmModal, T } from "@/components/ui";
import { colors } from "@/theme";

/** 카드·예산 설정에서 같은 모은 돈 안내를 연다. */
export function SeedMoneyHelp({
  label = false,
  size = 17,
  light = false,
}: {
  label?: boolean;
  size?: number;
  light?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const color = light ? "rgba(255,255,255,0.7)" : colors.textSub;
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {label && (
          <T size={size} color={color}>
            (모은 돈
          </T>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="모은 돈이 무엇인지 보기"
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation();
            setOpen(true);
          }}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 1,
            borderColor: color,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name="help" size={Math.round(size * 0.7)} color={color} />
        </Pressable>
        {label && (
          <T size={size} color={color}>
            )
          </T>
        )}
      </View>
      <ConfirmModal
        visible={open}
        title="모은 돈이 뭐예요?"
        message={
          "처음 입력한 모아둔 돈과 이후 저축으로 기록한 금액을 합친 값이에요. 생활비를 저축하면 남은 생활비에서 빠져요. 실제 계좌에서 이체되지는 않아요."
        }
        cancelLabel="닫기"
        confirmLabel="확인"
        onCancel={() => setOpen(false)}
        onConfirm={() => setOpen(false)}
      />
    </>
  );
}
