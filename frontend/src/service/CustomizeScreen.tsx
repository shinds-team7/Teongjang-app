import { CoinIcon } from "@/components/CoinIcon";
import Ionicons from "@expo/vector-icons/Ionicons";
import { randomUUID } from "expo-crypto";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Button, Card, Screen, T } from "@/components/ui";
import { SubHeader } from "@/components/SubHeader";
import { colors, radius } from "@/theme";
import { sessionGeneration } from "./api/client";
import {
  claimAdBonus,
  grantAdReward,
  equipOutfit,
  getOutfits,
  getWallet,
  purchaseOutfit,
} from "./coinApi";
import { AdRewardCard } from "./AdRewardCard";
import { showRewardedAd } from "./adReward";
import { useSession } from "./Session";
import {
  ATTENDANCE_OUTFIT_ID,
  DEFAULT_OUTFIT_ID,
  LOCKED_OUTFIT_SOURCE,
} from "./outfits";
import { OutfitView } from "./OutfitView";
import { PurchaseModal } from "./PurchaseModal";
import { RewardModal } from "./RewardModal";
import type { Outfit, OutfitList } from "./types";
import { ErrorNotice, Loading, money } from "./ui";
import { publishWallet, useWallet } from "./wallet";

const LEVEL_SLOTS = 6;

export function CustomizeScreen() {
  const [list, setList] = useState<OutfitList>();
  const [loadError, setLoadError] = useState<unknown>();
  const [error, setError] = useState<unknown>();
  const [selected, setSelected] = useState<string>();
  const [bought, setBought] = useState<Outfit | null>(null);
  const [busy, setBusy] = useState(false);
  const wallet = useWallet();
  const { user } = useSession();
  const [adMessage, setAdMessage] = useState("");
  // 광고를 다 보고 받은 코인 안내("+15 코인을 받았어요")
  const [adEarned, setAdEarned] = useState<{
    total: number;
    bonus: number;
  } | null>(null);
  const lock = useRef(false);
  const focus = useRef(0);

  const load = useCallback(() => {
    const seq = ++focus.current;
    const generation = sessionGeneration();
    setLoadError(undefined);
    // Only the ad button needs the wallet; without it the shop still works from the outfit list.
    getWallet()
      .then((w) => publishWallet(w, generation))
      .catch(() => {});
    getOutfits()
      .then((data) => {
        if (seq !== focus.current || generation !== sessionGeneration()) return;
        setList(data);
        // 처음에는 적용 중인 코스튬을 미리보기로 보여 준다
        setSelected(
          (prev) =>
            prev ?? data.items.find((o) => o.equipped)?.id ?? DEFAULT_OUTFIT_ID,
        );
      })
      .catch((e) => {
        if (seq === focus.current && generation === sessionGeneration())
          setLoadError(e);
      });
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        ++focus.current;
      };
    }, [load]),
  );

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    const started = focus.current;
    const generation = sessionGeneration();
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      if (started === focus.current && generation === sessionGeneration())
        setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const current = list?.items.find((o) => o.id === selected);
  const levels = (list?.items.filter((o) => o.unlockLevel !== null) ?? []).sort(
    (a, b) => (a.unlockLevel ?? 0) - (b.unlockLevel ?? 0),
  );
  const concepts = [
    {
      ids: ["outfit-03", "outfit-07", ATTENDANCE_OUTFIT_ID],
      placeholders: ["도전과제 달성하기"],
    },
    { ids: ["outfit-02", "outfit-01"], placeholders: ["도전과제 달성하기"] },
    { ids: ["outfit-04", "outfit-05"], placeholders: ["도전과제 달성하기"] },
    { ids: ["outfit-08"], placeholders: ["업데이트 예정", "업데이트 예정"] },
  ];
  // The outfit list carries the balance shown here; the shared wallet follows so the home and header stay in step.
  const buy = (outfit: Outfit) =>
    run(async () => {
      const generation = sessionGeneration();
      const next = await purchaseOutfit(outfit.id);
      setList(next);
      if (wallet)
        publishWallet({ ...wallet, balance: next.balance }, generation);
      setBought(outfit);
    });
  // 광고를 끝까지 보면(광고 SDK의 보상 이벤트) 기기에서 기본 10코인을 적립하고, 광고가 열려 있던 시간으로 보너스(+5·+10)를 더한다.
  const watchAd = () =>
    run(async () => {
      if (!user) return;
      setAdMessage("");
      const generation = sessionGeneration();
      const requestId = randomUUID();
      const { result, seconds } = await showRewardedAd();
      if (result === "failed") {
        setAdMessage("광고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요");
        return;
      }
      if (result === "closed") {
        setAdMessage("광고를 끝까지 봐야 코인을 받아요");
        return;
      }
      const granted = await grantAdReward(requestId);
      if (!granted.rewarded) {
        publishWallet(granted.wallet, generation);
        setAdMessage("오늘 받을 수 있는 광고 보상을 모두 받았어요");
        return;
      }
      const got = await claimAdBonus(requestId, seconds);
      publishWallet(got.wallet, generation);
      setList((l) => l && { ...l, balance: got.wallet.balance });
      if (generation === sessionGeneration())
        setAdEarned({ total: got.total, bonus: got.bonus });
    });
  const apply = (id: string) =>
    run(async () => {
      const generation = sessionGeneration();
      const next = await equipOutfit(id);
      if (wallet)
        publishWallet(
          { ...wallet, equippedOutfitId: next.equippedOutfitId },
          generation,
        );
      setBought(null);
      // 홈은 돌아올 때 다시 불러 새 코스튬을 보여 준다. 상점 아래 코인 내역까지 걷어 내고 홈으로 간다
      router.dismissTo("/home");
    });

  return (
    <View style={{ flex: 1 }}>
      <SubHeader title="상점" fallback="/home" />
      <Screen>
        <ErrorNotice error={loadError} retry={load} />
        {!list && !loadError && <Loading />}
        {list && selected && (
          <>
            <AdRewardCard
              balance={list.balance}
              wallet={wallet}
              busy={busy}
              message={adMessage}
              onWatch={watchAd}
            />
            <Card style={{ alignItems: "center", gap: 12 }}>
              <OutfitView
                outfitId={selected}
                accessibilityLabel={`${current?.name ?? "캐릭터"} 미리보기`}
                style={{
                  width: "100%",
                  aspectRatio: 16 / 9,
                  borderRadius: radius.soft,
                  overflow: "hidden",
                  backgroundColor: colors.stage,
                }}
              />
              {current && (
                <Action
                  outfit={current}
                  balance={list.balance}
                  busy={busy}
                  onBuy={() => buy(current)}
                  onApply={() => apply(current.id)}
                />
              )}
            </Card>
            <ErrorNotice error={error} />
            <T size={14} weight="700" color={colors.textSub}>
              코스튬
            </T>
            <Grid
              items={levels}
              selected={selected}
              onSelect={setSelected}
              placeholders={Array<string>(
                Math.max(0, LEVEL_SLOTS - levels.length),
              ).fill("등급 달성 시 해금")}
            />
            {concepts.map((concept, index) => (
              <View key={index} style={{ marginTop: 16 }}>
                <Grid
                  items={concept.ids
                    .map((id) => list.items.find((o) => o.id === id))
                    .filter((o): o is Outfit => !!o)}
                  selected={selected}
                  onSelect={setSelected}
                  placeholders={concept.placeholders.slice(
                    0,
                    3 -
                      concept.ids.filter((id) =>
                        list.items.some((o) => o.id === id),
                      ).length,
                  )}
                />
              </View>
            ))}
          </>
        )}
      </Screen>
      <PurchaseModal
        outfit={bought}
        busy={busy}
        onApply={() => bought && apply(bought.id)}
        onClose={() => setBought(null)}
      />
      <RewardModal
        reward={
          adEarned && {
            id: 0,
            reason: "AD_REWARD",
            amount: adEarned.total,
            refDate: null,
            createdAt: new Date().toISOString(),
          }
        }
        title={adEarned ? `+${adEarned.total} 코인을 받았어요` : undefined}
        // 제목에 받은 코인이 있어 본문·"+N" 줄은 두지 않는다(11-08)
        plain
        onClose={() => setAdEarned(null)}
      />
    </View>
  );
}

function Action({
  outfit,
  balance,
  busy,
  onBuy,
  onApply,
}: {
  outfit: Outfit;
  balance: number;
  busy: boolean;
  onBuy: () => void;
  onApply: () => void;
}) {
  const stretch = { alignSelf: "stretch" } as const;
  if (outfit.equipped)
    return <Button label="적용 중" variant="soft" disabled style={stretch} />;
  if (outfit.owned)
    return (
      <Button
        label="적용하기"
        disabled={busy}
        onPress={onApply}
        style={stretch}
      />
    );
  if (outfit.unlockLevel !== null)
    return <Button label="🔒" variant="soft" disabled style={stretch} />;
  if (outfit.id === ATTENDANCE_OUTFIT_ID)
    return <Button label="🔒" variant="soft" disabled style={stretch} />;
  const price = outfit.price ?? 0;
  return (
    <Button
      label={`${money(price)}코인으로 구매`}
      disabled={busy || price > balance}
      onPress={onBuy}
      style={stretch}
    />
  );
}

/** 잠긴 출석 보상과 준비 중인 칸은 누를 수 없다. */
function Grid({
  items,
  selected,
  onSelect,
  placeholders,
}: {
  items: Outfit[];
  selected: string;
  onSelect: (id: string) => void;
  placeholders: string[];
}) {
  return (
    <View style={grid.wrap}>
      {items.map((o) => {
        const on = o.id === selected;
        const hideLocked = o.id === ATTENDANCE_OUTFIT_ID && !o.owned;
        const label = o.owned
          ? "보유 중"
          : o.unlockLevel !== null
            ? "등급 달성 시 해금"
            : hideLocked
              ? "도전과제 달성하기"
              : <><CoinIcon size={13} /> {money(o.price ?? 0)}</>;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityLabel={o.name}
            accessibilityState={{ selected: on, disabled: hideLocked }}
            disabled={hideLocked}
            onPress={() => onSelect(o.id)}
            style={[grid.cell, on && grid.on]}
          >
            <View style={grid.thumbBox}>
              {hideLocked && !o.owned ? (
                <LockedOutfitThumbnail />
              ) : (
                <OutfitView outfitId={o.id} play={false} style={grid.thumb} />
              )}
              {!o.owned && !hideLocked && (
                <View style={[StyleSheet.absoluteFill, grid.shade]}>
                  <Ionicons name="lock-closed" size={18} color="#fff" />
                </View>
              )}
            </View>
            <T size={12} color={colors.textMuted}>
              {label}
            </T>
          </Pressable>
        );
      })}
      {placeholders.map((caption, i) => (
        <View
          key={`empty-${i}`}
          accessible
          accessibilityLabel={`준비 중인 코스튬, ${caption}`}
          style={grid.cell}
        >
          <LockedOutfitThumbnail />
          {/* 이름 칸 높이를 맞춰 옆 칸과 줄이 어긋나지 않게 한다 */}
          <T size={12} color={colors.textMuted}>
            {caption}
          </T>
        </View>
      ))}
    </View>
  );
}

/** 출석·도전과제·업데이트 예정은 흰색 고양이 위에 같은 잠금 표시를 겹친다. */
function LockedOutfitThumbnail() {
  return (
    <View style={grid.thumb} testID="locked-outfit-thumbnail">
      <Image
        source={LOCKED_OUTFIT_SOURCE}
        resizeMode="contain"
        style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
      />
      <View style={[StyleSheet.absoluteFill, grid.shade]}>
        <Ionicons name="lock-closed" size={18} color="#fff" />
      </View>
    </View>
  );
}

const grid = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cell: {
    width: "31%",
    padding: 10,
    gap: 6,
    alignItems: "center",
    borderRadius: radius.soft,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  on: {
    backgroundColor: colors.brandSoft,
    borderWidth: 2,
    borderColor: colors.brand,
  },
  thumbBox: { width: "100%" },
  thumb: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: radius.soft,
    overflow: "hidden",
    backgroundColor: colors.stage,
  },
  shade: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.soft,
    backgroundColor: "rgba(16, 24, 40, 0.64)",
  },
});
