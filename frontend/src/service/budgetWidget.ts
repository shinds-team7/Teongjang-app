import { native, hideWidget } from "./widgetNative";
import { useEffect } from "react";

import { api, sessionGeneration } from "./api/client";
import { useSession } from "./Session";
import { useDeviceLock } from "./DeviceLock";
import { useWidgetSetting } from "./reminderSetting";
import type { Today } from "./types";

export function useBudgetWidget() {
  const { user, revision } = useSession();
  const [show] = useWidgetSetting();
  const lock = useDeviceLock();
  const owner = user?.onboarded ? user.id : undefined;
  useEffect(() => {
    if (!native?.widget) return;
    if (!owner || !show || lock.enabled) {
      void hideWidget();
      return;
    }
    const generation = sessionGeneration();
    const controller = new AbortController();
    const { signal } = controller;
    void api<Today>("/budget/today", { signal }).then(today => {
      if (!signal.aborted && generation === sessionGeneration())
        return native?.widget?.(today.date, today.todayAvailable);
    }).catch(() => {
      if (!signal.aborted) void hideWidget();
    });
    return () => controller.abort();
  }, [owner, revision, show, lock.enabled]);
}
