import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "@/theme";
import { Button, Card, T } from "@/components/ui";
import { APP_VERSION, SUPPORT_EMAIL } from "@/service/config";
import { ErrorNotice, Page } from "@/service/ui";
export default function Support() {
  const [error, setError] = useState<unknown>();
  const [expanded, setExpanded] = useState<string | null>(null);
  const faq = [
    [
      "잔액이 실제와 달라요",
      "표시된 금액은 입력한 잔액·기록 기준 추정이에요. 마이 → 예산 설정 수정에서 실제 잔액과 기준 시각을 맞추고 빠진 거래를 기록해 주세요. 기준 시각 이전 거래는 이미 잔액에 반영된 것으로 봐요.",
    ],
    [
      "카테고리를 추가하고 싶어요",
      "+ 버튼으로 여는 거래 기록 화면의 카테고리 마지막 칩에서 + 추가를 누르거나, 마이 → 카테고리 관리에서 추가할 수 있어요.",
    ],
    [
      "휴대폰을 바꾸려고 해요",
      "기록은 이 기기에만 저장돼요. 마이 → 백업·복원에서 백업 파일을 만들어 클라우드 드라이브 등에 보관하고, 새 휴대폰의 시작 화면이나 마이 → 백업·복원에서 [백업 파일 불러오기]로 복원해 주세요. 백업 파일 암호를 켰다면 같은 암호가 필요하고, 잊으면 그 파일을 열 수 없어요.",
    ],
    [
      "기록을 모두 지우고 싶어요",
      '마이 → 모든 기록 지우기에서 확인 문구 "삭제"를 입력하면 이 기기의 기록이 즉시 지워져요. 앱을 삭제해도 기록이 함께 지워져요.',
    ],
    [
      "예전에 쓰던 계정이 있어요",
      "3.0부터 가입·로그인이 없어졌어요. 이전 버전을 쓰던 휴대폰에서 3.0으로 업데이트하면 처음 열 때 예전 기록을 이 기기로 자동으로 옮겨요(인터넷 연결 필요, 2026년 12월 30일까지). 이전 서버의 정보는 그날 삭제돼요. 그 전에 삭제를 원하면 가입한 이메일로 지원 이메일에 요청해 주세요.",
    ],
  ];
  return (
    <Page title="고객지원">
      <Card style={{ gap: 12 }}>
        <T size={20} weight="800">
          도움이 필요하신가요?
        </T>
        <T>문의: {SUPPORT_EMAIL}</T>
        <Button
          label="이메일로 문의하기"
          onPress={() =>
            Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
              setError(
                `메일 앱을 열 수 없어요. ${SUPPORT_EMAIL}로 문의해 주세요`,
              ),
            )
          }
        />
        <ErrorNotice error={error} />
      </Card>
      <T size={17} weight="700">
        자주 묻는 질문
      </T>
      {faq.map(([title, body]) => (
        <Card key={title} style={{ gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityState={{ expanded: expanded === title }}
            aria-expanded={expanded === title}
            onPress={() => setExpanded(expanded === title ? null : title)}
            style={{
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <T weight="700" style={{ flex: 1 }}>
              {title}
            </T>
            <Ionicons
              name={expanded === title ? "chevron-up" : "chevron-down"}
              size={20}
              color={colors.textSub}
            />
          </Pressable>
          {expanded === title && (
            <View>
              <T style={{ lineHeight: 23 }}>{body}</T>
            </View>
          )}
        </Card>
      ))}
      <T>앱 버전 {APP_VERSION}</T>
    </Page>
  );
}
