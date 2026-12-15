import { router } from "expo-router";
import { Platform, Share, View } from "react-native";
import { Button, Sheet, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import {
  imageImportSupported,
  useImageImport,
} from "./receiptImport/useImageImport";
import { voiceInputAvailable } from "./voiceInput";
import { useUpdatingNotice } from "./UpdatingNotice";
/** + 버튼이 여는 시트. 음성 입력(예정 지출), 이미지에서 가져오기, 직접 입력 중 고른다. */
export function AddTransactionSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const imageImport = useImageImport();
  const toast = useToast();
  const voice = useUpdatingNotice("음성 입력");
  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title="거래 추가"
      >
        <View style={{ gap: 10 }}>
          {voiceInputAvailable() && (
            <Button
              label="음성 입력"
              icon="mic"
              onPress={() => {
                onClose();
                voice.open();
              }}
            />
          )}
          {Platform.OS !== "ios" && (
            <Button
              label="결제내역 스크린샷 등록"
              icon="image-outline"
              disabled={!imageImportSupported || imageImport.busy}
              onPress={() => {
                onClose();
                imageImport.start();
              }}
            />
          )}
          {Platform.OS !== "ios" && !imageImportSupported && (
            <T size={13}>결제내역 스크린샷 등록은 Android 앱에서 쓸 수 있어요</T>
          )}
          <Button
            label="직접 입력"
            variant="soft"
            icon="create-outline"
            onPress={() => {
              onClose();
              router.push("/transactions/new");
            }}
          />
        </View>
      </Sheet>
      {voice.modal}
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
