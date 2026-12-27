import { CoinIcon } from "@/components/CoinIcon";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { T } from "@/components/ui";
import { SubHeader } from "@/components/SubHeader";
import { SwipeToDelete } from "@/components/SwipeToDelete";
import { colors } from "@/theme";
import { useInbox, type InboxItem } from "./inbox";
import {
  deleteInboxItem,
  markInboxItemRead,
  markInboxItemsRead,
} from "./inboxStore";
import { ErrorNotice, Loading, seoulDate } from "./ui";

/**
 * 알림함. 헤더 종 아이콘에서 들어온다. 최근 30일의 코인 적립·사용, 고정지출 자동 기록,
 * 오늘 예산 상태, 이 기기에서 보낸 시드머니·기록 알림을 최신순으로 보여 준다.
 * 직접 누른 항목만 읽음으로 하고, 맨 위 [전체 확인]은 한꺼번에 읽음으로 한다.
 * 알림은 왼쪽으로 밀어 지울 수 있다(지운 알림은 이 기기에서만 숨긴다).
 */
export function NotificationsScreen() {
  const { id, items, isUnread, error, loading, retry } = useInbox();
  // 밀어서 지운 직후 저장이 반영되기 전까지 바로 숨긴다
  const [removed, setRemoved] = useState<string[]>([]);

  const groups = new Map<string, InboxItem[]>();
  (items ?? [])
    .filter((item) => !removed.includes(item.key))
    .forEach((item) => {
      const d = seoulDay(item.at);
      groups.set(d, [...(groups.get(d) ?? []), item]);
    });
  const unread = (items ?? []).filter(
    (item) => !removed.includes(item.key) && isUnread(item),
  );

  return (
    <View style={{ flex: 1 }}>
      <SubHeader title="알림함" fallback="/home" />
      <ScrollView
        accessibilityLabel="알림 목록"
        style={{ flex: 1, backgroundColor: colors.card }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <ErrorNotice error={error} retry={retry} />
        {loading ? (
          <Loading />
        ) : (
          items && (
            <View style={{ flex: 1, backgroundColor: colors.card }}>
              {groups.size === 0 && (
                <T style={{ paddingVertical: 24, textAlign: "center" }}>
                  최근 30일 동안 온 알림이 없어요
                </T>
              )}
              {[...groups].map(([date, list], i) => (
                <View key={date}>
                  <View style={styles.dateRow}>
                    <T size={14} weight="700" color={colors.textSub}>
                      {date === seoulDate() ? "오늘" : date}
                    </T>
                    {i === 0 && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="알림 전체 확인"
                        accessibilityState={{ disabled: unread.length === 0 }}
                        disabled={unread.length === 0}
                        hitSlop={8}
                        onPress={() => {
                          if (id)
                            markInboxItemsRead(id, unread).catch(() => {});
                        }}
                      >
                        <T
                          size={12}
                          color={colors.brandDark}
                          style={[
                            styles.readAll,
                            unread.length === 0 && { opacity: 0.5 },
                          ]}
                        >
                          전체 확인
                        </T>
                      </Pressable>
                    )}
                  </View>
                  {list.map((item) => (
                    <View key={item.key} style={styles.swipe}>
                      <SwipeToDelete
                        background={
                          colors.card
                        }
                        deleteLabel="알림 삭제"
                        onDelete={() => {
                          setRemoved((x) => [...x, item.key]);
                          if (id) deleteInboxItem(id, item).catch(() => {});
                        }}
                      >
                        <Row
                          item={item}
                          fresh={isUnread(item)}
                          onOpen={() => {
                            if (id) markInboxItemRead(id, item).catch(() => {});
                            router.push(item.href);
                          }}
                        />
                      </SwipeToDelete>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )
        )}
      </ScrollView>
    </View>
  );
}

function seoulDay(at: number) {
  return new Date(at + 9 * 3600000).toISOString().slice(0, 10);
}

function Row({
  item,
  fresh,
  onOpen,
}: {
  item: InboxItem;
  fresh: boolean;
  onOpen: () => void;
}) {
  const time = new Date(item.at + 9 * 3600000).toISOString().slice(11, 16);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        fresh ? "새 알림" : "",
        item.title,
        item.detail,
        time,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onOpen}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.sunken }]}
    >
      <View style={[styles.icon, { backgroundColor: item.color + "12" }]}>
        {item.icon === "coin" ? (
          <CoinIcon size={23} />
        ) : (
          <Ionicons name={item.icon} size={20} color={item.color} />
        )}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T size={15} weight={fresh ? "700" : "500"} num>
          {item.title}
        </T>
        {item.detail !== "" && (
          <T size={13} color={colors.textSub} style={{ lineHeight: 20 }}>
            {item.detail}
          </T>
        )}
      </View>
      {fresh && <View style={styles.fresh} />}
      <T size={12} color={colors.textMuted} num>
        {time}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dateRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingVertical: 12, backgroundColor: "#F5F7FA",
  },
  readAll: { fontWeight: "600" },
  swipe: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E6EAF0" },
  row: { flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 17, paddingHorizontal: 18, backgroundColor: colors.card },
  fresh: { height: 7, width: 7, borderRadius: 4, backgroundColor: "#386AD8" },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
