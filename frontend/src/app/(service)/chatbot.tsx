import { router } from "expo-router";
import { UpdatingModal } from "@/service/UpdatingNotice";

/** AI 메이트는 3.0에서 쉬는 중이다. 알림·예전 링크로 들어와도 안내만 띄우고 돌아간다. */
export default function Route() {
  return (
    <UpdatingModal
      visible
      feature="AI 메이트"
      onClose={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
    />
  );
}
