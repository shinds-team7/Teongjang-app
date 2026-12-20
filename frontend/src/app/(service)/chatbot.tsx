import { router } from "expo-router";
import { MateScreen } from "@/service/mate/MateScreen";
import { nano } from "@/service/mate/nano";
import { UpdatingModal } from "@/service/UpdatingNotice";

/**
 * AI 메이트(3.1, 기기 안 Gemini Nano). Gemini Nano 모듈이 없는 빌드(3.0 바이너리·iOS·웹)에서는
 * 지금처럼 "업데이트 중" 안내만 띄우고 돌아간다.
 */
export default function Route() {
  if (nano.present) return <MateScreen />;
  return (
    <UpdatingModal
      visible
      feature="AI 메이트"
      onClose={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
    />
  );
}
