import { T } from "@/components/ui";
import { Page } from "./ui";

// Keep the historical route usable for old bookmarks without requesting a link.
export function WebLinksScreen() {
  return (
    <Page title="웹사이트 연동 안내">
      <T weight="800" size={20}>이 버전에서는 웹사이트 연동을 지원하지 않아요</T>
      <T>기존 거래와 모은 돈은 앱에서 계속 확인할 수 있어요.</T>
    </Page>
  );
}
