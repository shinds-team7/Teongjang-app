import { router, useFocusEffect } from "expo-router";
import * as Updates from "expo-updates";
import { useCallback, useRef, useState } from "react";
import { seoulDate } from "../ui";
import {
  getLastRecognitionStats,
  imageImportSupported,
  pickAndRecognize,
} from "./ocr";
import { createImportDiagnostic } from "./diagnostics";
import { parseReceipt } from "./parse";
import { setPending } from "./store";
export { imageImportSupported };
/**
 * 스크린샷 1장을 골라 거래 후보를 읽고 검토 화면으로 보낸다. 실패하면 사용자에게 보여 줄 문장을 error에 둔다.
 * replace: 지금 화면(빈 입력 화면)을 검토 화면으로 바꿔, 검토를 마치면 그 전 화면으로 돌아가게 한다.
 */
export function useImageImport({ replace = false }: { replace?: boolean } = {}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [diagnostic, setDiagnostic] =
    useState<ReturnType<typeof createImportDiagnostic>>();
  const lock = useRef(false);
  useFocusEffect(
    useCallback(() => {
      lock.current = false;
      setBusy(false);
    }, []),
  );
  const start = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    setDiagnostic(undefined);
    let leaving = false;
    try {
      const lines = await pickAndRecognize();
      if (!lines) return;
      const { items } = parseReceipt(lines, seoulDate());
      if (items.length === 0) {
        setDiagnostic(
          createImportDiagnostic(
            lines,
            getLastRecognitionStats(),
            Updates,
            "no-transactions",
          ),
        );
        setError(
          "거래내역을 읽지 못했어요. 은행·카드·페이 앱의 거래내역 목록 화면을 캡처해 올려 주세요",
        );
        return;
      }
      setPending(items);
      if (replace) router.replace("/transactions/import");
      else router.push("/transactions/import");
      leaving = true;
    } catch (e) {
      // Play services downloads the OCR model after install. Until it lands, ask to retry instead of "this device can't".
      if (
        (e as { code?: unknown } | null)?.code === "ERR_OCR_MODEL_DOWNLOADING"
      ) {
        setError("글자 인식을 준비하고 있어요. 잠시 후 다시 시도해 주세요");
        return;
      }
      setDiagnostic(
        createImportDiagnostic(
          [],
          getLastRecognitionStats(),
          Updates,
          "recognition-error",
        ),
      );
      setError("이 기기에서는 이미지를 읽지 못했어요. 직접 입력해 주세요");
    } finally {
      if (!leaving) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  return {
    start,
    busy,
    error,
    diagnostic,
    clearError: () => {
      setError(undefined);
      setDiagnostic(undefined);
    },
  };
}
