import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { Button, T } from "@/components/ui";
import { ADULT_KEY, adultConfirmed, needsAgeCheck } from "./mate/ageGate";
import { nano } from "./mate/nano";
import { readStorage } from "./storage";
import { reportFacts, selectedFact } from "./reportFacts";
import type { Analysis } from "./types";

export function ReportExplanation({ current, previous }: { current: Analysis; previous: Analysis }) {
  const [result, setResult] = useState<string>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);
  if (!needsAgeCheck({ present: nano.present, os: Platform.OS, version: Platform.Version })) return null;
  const { facts, total, delta } = reportFacts(current, previous);
  if (!facts.length) return null;

  async function explain() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setResult(undefined);
    let started = false;
    try {
      const confirmed = adultConfirmed(await readStorage(ADULT_KEY));
      if (signal.aborted) return;
      if (!confirmed) {
        setResult("AI 메이트에서 만 18세 이상 확인을 먼저 해 주세요.");
        return;
      }
      const status = await nano.status();
      if (signal.aborted) return;
      if (status !== "AVAILABLE") {
        setResult("AI 메이트를 사용할 수 없어요. 아래에서 거래내역을 확인해 주세요.");
        return;
      }
      started = true;
      // Only anonymous totals go to the on-device model, never merchant or category names.
      const raw = await nano.generate({
        system: "총지출 변화를 가장 잘 설명하는 분류를 골라 번호 하나만 답하세요. 총액이 같으면 가장 크게 바뀐 분류를 고르세요.",
        prompt: [`총지출 변화: ${delta}원`, ...facts.map((f, i) => `${i + 1}번: ${f.before}원 → ${f.amount}원`)].join("\n"),
        maxOutputTokens: 16, signal,
      });
      const index = selectedFact(raw, facts.length);
      if (!signal.aborted) setResult(index === undefined ? "AI가 비교할 분류를 고르지 못했어요." : total + " " + facts[index].text);
    } catch {
      if (!signal.aborted) setResult("AI 설명을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      if (started && !signal.aborted) void nano.release();
      if (!signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Button variant="soft" label={busy ? "비교하는 중…" : "AI 메이트로 지출 변화 보기"} disabled={busy} onPress={explain} />
      {result && <T>{result}</T>}
    </View>
  );
}
