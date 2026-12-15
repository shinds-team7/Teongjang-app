import { useState } from "react";
import { Modal, View } from "react-native";
import { Button, T, styles } from "@/components/ui";
import { colors } from "@/theme";

/** 은/는: 마지막 글자에 받침이 있으면 은. 한글이 아니면(영문 등) 는. */
function topic(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? "은" : "는";
}

/** Features that need an AI or file-reading server (AI 메이트, 음성 일정, 거래내역서 PDF) are paused in 3.0. */
export function UpdatingModal({ visible, feature, onClose }: { visible: boolean; feature: string; onClose: () => void }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.dim, styles.dimBg, { justifyContent: "center", padding: 28 }]}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <T size={18} weight="700" accessibilityRole="header">
            업데이트 중이에요
          </T>
          <T size={14} color={colors.textSub} style={{ lineHeight: 21, marginTop: 10 }}>
            {`${feature}${topic(feature)} 더 안전하게 쓸 수 있도록 고치고 있어요. 다음 버전에서 다시 쓸 수 있어요.`}
          </T>
          <Button label="확인" style={{ height: 48, marginTop: 22 }} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/** open() shows the notice; render `modal` once in the screen. */
export function useUpdatingNotice(feature: string) {
  const [visible, setVisible] = useState(false);
  return {
    open: () => setVisible(true),
    modal: <UpdatingModal visible={visible} feature={feature} onClose={() => setVisible(false)} />,
  };
}
