// AI 답변 신고 시트. 가장 최근 답변이 기본 선택, 사유 4개, 추가 설명(선택, 200자), 답변 원문 함께 보내기(기본 꺼짐),
// 보내는 내용 미리보기. 실패하면 시트를 그대로 두고 다시 보낼 수 있다(같은 신고 번호). 성공은 부른 쪽이 토스트로 알린다.
import { useRef, useState } from "react";
import { Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { Button, RadioMark, Sheet, SwitchMark, T } from "@/components/ui";
import { colors, noOutline } from "@/theme";
import { APP_VERSION } from "../config";
import {
  buildReport,
  DETAIL_MAX,
  newReportId,
  REPORT_REASONS,
  REPORT_URL,
  ReportError,
  reportErrorText,
  sendReport,
  type ReportReason,
} from "./report";

export type ReportableAnswer = { id: number; text: string };

// The web build serves the same function at its own origin (no cross-origin request).
const url = Platform.OS === "web" ? "/api/ai-report" : REPORT_URL;

export function ReportSheet({
  visible,
  answers,
  onClose,
  onSent,
}: {
  visible: boolean;
  /** Newest first. */
  answers: ReportableAnswer[];
  onClose: () => void;
  onSent: (answerId: number) => void;
}) {
  // The parent remounts this sheet (key) on every opening, so each opening is a fresh draft on the newest answer.
  const [answerId, setAnswerId] = useState<number | null>(() => answers[0]?.id ?? null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [includeAnswer, setIncludeAnswer] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialId] = useState(newReportId);
  const draftId = useRef(initialId);
  const lock = useRef(false);

  const answer = answers.find((a) => a.id === answerId) ?? answers[0];
  const changed = () => {
    setError(null);
    draftId.current = newReportId();
  };
  const reasonLabel = REPORT_REASONS.find((r) => r.code === reason)?.label;

  const submit = async () => {
    if (lock.current || !reason || !answer) return;
    lock.current = true;
    setSending(true);
    setError(null);
    try {
      const payload = buildReport({ id: draftId.current, reason, detail, answer: answer.text, includeAnswer, appVersion: APP_VERSION });
      await sendReport(payload, { url });
      onSent(answer.id);
    } catch (e) {
      setError(reportErrorText(e instanceof ReportError ? e.kind : "failed"));
    } finally {
      lock.current = false;
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={sending ? () => {} : onClose} title="AI 답변 신고">
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 18, paddingBottom: 4 }}>
        {answers.length > 1 ? (
          <View style={{ gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="신고할 답변">
            <T size={13} weight="700" color={colors.textSub}>
              신고할 답변
            </T>
            <ScrollView style={{ maxHeight: 156 }} nestedScrollEnabled>
              {answers.map((a) => (
                <Pressable
                  key={a.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: a.id === answer?.id }}
                  aria-checked={a.id === answer?.id}
                  onPress={() => {
                    setAnswerId(a.id);
                    changed();
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }}
                >
                  <RadioMark on={a.id === answer?.id} />
                  <T size={14} numberOfLines={2} style={{ flex: 1 }}>
                    {a.text.replace(/\*\*/g, "")}
                  </T>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={{ gap: 2 }} accessibilityRole="radiogroup" accessibilityLabel="신고 사유">
          <T size={13} weight="700" color={colors.textSub}>
            신고 사유
          </T>
          {REPORT_REASONS.map((r) => (
            <Pressable
              key={r.code}
              accessibilityRole="radio"
              accessibilityLabel={r.label}
              accessibilityState={{ checked: reason === r.code }}
              aria-checked={reason === r.code}
              onPress={() => {
                setReason(r.code);
                changed();
              }}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 }}
            >
              <RadioMark on={reason === r.code} />
              <T size={15}>{r.label}</T>
            </Pressable>
          ))}
        </View>

        <TextInput
          accessibilityLabel="추가 설명 (선택)"
          placeholder="추가 설명 (선택)"
          placeholderTextColor={colors.placeholder}
          value={detail}
          onChangeText={(t) => {
            setDetail(t);
            changed();
          }}
          maxLength={DETAIL_MAX}
          multiline
          style={[
            {
              minHeight: 72,
              borderWidth: 1,
              borderColor: colors.borderInput,
              borderRadius: 12,
              padding: 12,
              fontSize: 15,
              color: colors.text,
              textAlignVertical: "top",
            },
            noOutline,
          ]}
        />

        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="답변 원문 함께 보내기"
          accessibilityState={{ checked: includeAnswer }}
          aria-checked={includeAnswer}
          onPress={() => {
            setIncludeAnswer((v) => !v);
            changed();
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <T size={15} style={{ flex: 1 }}>
            답변 원문 함께 보내기
          </T>
          <SwitchMark on={includeAnswer} />
        </Pressable>

        <View
          style={{ gap: 4, backgroundColor: colors.bg, borderRadius: 12, padding: 12 }}
          accessibilityLabel="보내는 내용"
        >
          <T size={13} weight="700" color={colors.textSub}>
            보내는 내용
          </T>
          <T size={13} color={colors.textSub}>
            신고 사유 · {reasonLabel ?? "선택 전"}
          </T>
          {detail.trim() ? (
            <T size={13} color={colors.textSub} numberOfLines={3}>
              추가 설명 · {detail.trim()}
            </T>
          ) : null}
          <T size={13} color={colors.textSub} numberOfLines={includeAnswer ? 4 : 1}>
            답변 원문 · {includeAnswer && answer ? answer.text.replace(/\*\*/g, "") : "보내지 않음"}
          </T>
          <T size={13} color={colors.textSub}>
            앱 버전 · {APP_VERSION}
          </T>
        </View>

        {error ? (
          <T size={13} color={colors.danger} accessibilityRole="alert">
            {error}
          </T>
        ) : null}
        <Button
          label={sending ? "보내는 중" : "신고하기"}
          disabled={!reason || !answer || sending}
          onPress={() => void submit()}
        />
      </ScrollView>
    </Sheet>
  );
}
