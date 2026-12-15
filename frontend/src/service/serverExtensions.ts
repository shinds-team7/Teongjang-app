/** 예정 지출·카테고리 편집 같은 2.x 서버 확장 기능. 3.0부터는 기기 원장이 모두 처리하므로 항상 쓸 수 있다. */
export function useServerExtensions() {
  return { available: true, checking: false };
}
