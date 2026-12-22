/**
 * 이미 선택된 하단 탭을 다시 눌렀을 때 그 탭 화면에 알린다. 하단 탭 바는 직접 만든 것이라
 * React Navigation의 tabPress·useScrollToTop이 오지 않는다. 화면은 useTabReselect(href, 할 일)로 등록하고,
 * 탭 바는 선택된 탭이 다시 눌리면 reselectTab(href)를 부른다. 등록한 화면이 없으면 false.
 */
import { useEffect, useRef } from "react";

const handlers = new Map<string, () => void>();

export function useTabReselect(href: string, onReselect: () => void) {
  const latest = useRef(onReselect);
  useEffect(() => {
    latest.current = onReselect;
  });
  useEffect(() => {
    const handler = () => latest.current();
    handlers.set(href, handler);
    return () => {
      if (handlers.get(href) === handler) handlers.delete(href);
    };
  }, [href]);
}

export function reselectTab(href: string) {
  const handler = handlers.get(href);
  handler?.();
  return !!handler;
}
