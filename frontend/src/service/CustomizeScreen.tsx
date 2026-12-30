import { CoinIcon } from "@/components/CoinIcon";
import Ionicons from "@expo/vector-icons/Ionicons";
import { randomUUID } from "expo-crypto";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Sheet, T } from "@/components/ui";
import { goBack } from "@/components/SubHeader";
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
  outfitSource,
} from "./outfits";
import { OutfitView } from "./OutfitView";
import { PurchaseModal } from "./PurchaseModal";
import { RewardModal } from "./RewardModal";
import type { Outfit, OutfitList } from "./types";
import { ErrorNotice, Loading, money } from "./ui";
import { publishWallet, useWallet } from "./wallet";

const tabs = ["전체", "코인 상품", "성장 보상", "보유 중"] as const;
type Tab = typeof tabs[number];
const characters = ["모두", "솔이", "루카", "탄이", "모리"] as const;
type Character = typeof characters[number];
const themes = [
  { title: "조선", ids: ["outfit-03", "outfit-07", ATTENDANCE_OUTFIT_ID] },
  { title: "현대", ids: ["outfit-02", "outfit-01"] },
  { title: "할로윈", ids: ["outfit-04", "outfit-05"] },
  { title: "크리스마스", ids: ["outfit-08"] },
];
const hidden = (o: Outfit) => o.id === ATTENDANCE_OUTFIT_ID && !o.owned;

function groups(items: Outfit[], tab: Tab, character: Character) {
  const levels = items.filter(o => o.unlockLevel !== null).sort((a,b) => a.unlockLevel! - b.unlockLevel!);
  const soli = [
    { title: "성장 보상", items: levels, empty: Math.max(0, 6 - levels.length), placeholder: "등급 달성 시 해금" },
    ...themes.map(t => ({
      title: t.title,
      items: t.ids.map(id => items.find(o => o.id === id)).filter((o): o is Outfit => !!o),
      empty: 3 - t.ids.length, placeholder: t.title === "크리스마스" ? "업데이트 예정" : "도전과제 달성하기",
    })),
  ];
  const luka = items.filter(o => o.id === "outfit-09");
  const all = [
    ...(character === "모두" || character === "솔이" ? soli.map(group => ({ ...group, character: "솔이" })) : []),
    ...(luka.length && (character === "모두" || character === "루카")
      ? [{ character: "루카", title: "기본", items: luka, empty: 0, placeholder: "" }]
      : []),
  ];
  if (tab === "전체") return all;
  return all.map(group => ({ ...group, empty: 0, items: group.items.filter(o =>
    tab === "코인 상품" ? o.price !== null : tab === "성장 보상" ? o.unlockLevel !== null : o.owned
  ) })).filter(group => group.items.length);
}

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

  const [character, setCharacter] = useState<Character>("모두");
  const [tab, setTab] = useState<Tab>("전체");
  const [showAds, setShowAds] = useState(false);
  const { height } = useWindowDimensions();
  const catalog = useRef<ScrollView>(null);
  const sections = groups(list?.items ?? [], tab, character);
  const options = sections.flatMap(g => g.items).filter(o => !hidden(o));
  const current = options.find(o => o.id === selected) ?? options[0];
  const section = sections.find(g => current && g.items.includes(current));
  const select = (id: string) => {
    setSelected(id);
    setError(undefined);
  };
  const filter = (who: Character, nextTab: Tab) => {
    setCharacter(who);
    setTab(nextTab);
    const next = groups(list?.items ?? [], nextTab, who).flatMap(g => g.items).filter(o => !hidden(o));
    const first = next.find(o => o.id === current?.id) ?? next[0];
    if (first) select(first.id);
    else setError(undefined);
    catalog.current?.scrollTo({ y: 0, animated: false });
  };
  const move = (step: number) => {
    if (!current || options.length < 2) return;
    select(options[(options.indexOf(current) + step + options.length) % options.length].id);
  };
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) > 40) move(g.dx < 0 ? 1 : -1); },
  });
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
    <View style={grid.screen}>
      <View style={grid.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로 가기" hitSlop={10} onPress={() => goBack("/home")}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <T size={19} weight="800" style={{ flex: 1 }}>코스튬 상점</T>
        {list && (
          <Pressable style={grid.balance} accessibilityRole="button" accessibilityLabel={`코인 ${list.balance}개`}
            accessibilityHint="광고 보상 보기" disabled={busy || Platform.OS === "ios"}
            hitSlop={6} onPress={() => setShowAds(true)}>
            <CoinIcon size={19} />
            <T weight="800" num>{money(list.balance)}</T>
            {Platform.OS !== "ios" && <Ionicons name="add" size={18} color={colors.brand} />}
          </Pressable>
        )}
      </View>
      <ErrorNotice error={loadError} retry={load} />
      {!list && !loadError && <Loading />}
      {list && <>
        <View style={grid.characters} accessibilityRole="tablist" accessibilityLabel="캐릭터">
          {characters.map(who => {
            const soon = who === "탄이" || who === "모리";
            const chosen = who === character;
            return (
              <Pressable key={who} accessibilityRole="tab"
                accessibilityLabel={who + (soon ? " 출시 예정" : " 캐릭터")}
                accessibilityState={{ selected: chosen, disabled: soon }}
                disabled={soon} onPress={() => filter(who, "전체")}
                style={[grid.character, chosen && { backgroundColor: colors.brand }]}>
                <T size={14} weight="700" color={chosen ? "#fff" : soon ? colors.textMuted : colors.text}>{who}</T>
                {soon && <T size={10} color={colors.textMuted}>준비 중</T>}
              </Pressable>
            );
          })}
        </View>
        {current && <>
          <View style={[grid.stage, { height: Math.min(252, height * 0.245) }]} {...swipe.panHandlers}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <OutfitView outfitId={current.id} accessibilityLabel={`${current.name} 미리보기`} style={grid.preview} />
            </View>
            <Ionicons name="sparkles" size={17} color="#85A1F2" style={{ position: "absolute", top: "20%", left: "17%" }} />
            <Ionicons name="sparkles" size={16} color="#E9A932" style={{ position: "absolute", bottom: "22%", right: "18%" }} />
            {options.length > 1 && ([-1, 1] as const).map(step => (
              <Pressable key={step} accessibilityRole="button" accessibilityLabel={step < 0 ? "이전 코스튬" : "다음 코스튬"}
                hitSlop={5} onPress={() => move(step)} style={grid.arrow}>
                <Ionicons name={step < 0 ? "chevron-back" : "chevron-forward"} size={22} color={colors.textSub} />
              </Pressable>
            ))}
          </View>
          <View style={grid.detail}>
            <View style={{ flex: 1, gap: 4 }}>
              <T size={13} color={colors.textSub} weight="600">{section?.title}</T>
              <T size={22} weight="800" accessibilityLiveRegion="polite">{current.name}</T>
            </View>
            <Action outfit={current} balance={list.balance} busy={busy}
              onBuy={() => buy(current)} onApply={() => apply(current.id)} />
          </View>
        </>}
        <ErrorNotice error={error} />
        {!!adMessage && <T style={{ textAlign: "center", paddingBottom: 8 }} size={13}>{adMessage}</T>}
        <View style={grid.drawer}>
          <View style={grid.nav} accessibilityRole="tablist">
            {tabs.map(t => (
              <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }}
                style={[grid.tab, t === tab && { borderBottomColor: colors.brand }]}
                onPress={() => filter(character, t)}>
                <T size={14} weight="700" color={t === tab ? colors.brand : colors.textMuted}>{t}</T>
              </Pressable>
            ))}
          </View>
          <ScrollView ref={catalog} contentContainerStyle={grid.list}>
            {!sections.length && <T color={colors.textMuted}>표시할 코스튬이 없어요</T>}
            {sections.map(group => (
              <View key={group.character + group.title} style={{ gap: 10 }}>
                <T size={15} weight="700" accessibilityRole="header">
                  {group.character} · {group.title}
                </T>
                <Grid items={group.items} selected={current?.id}
                  onSelect={select} placeholders={Array<string>(group.empty).fill(group.placeholder)} />
              </View>
            ))}
          </ScrollView>
        </View>
        <Sheet visible={showAds} title="코인 모으기" onClose={() => setShowAds(false)}>
          <AdRewardCard balance={list.balance} wallet={wallet} busy={busy} message={adMessage}
            onWatch={() => { setShowAds(false); watchAd(); }} />
        </Sheet>
      </>}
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
  const locked = !outfit.owned && outfit.unlockLevel !== null;
  const price = outfit.price ?? 0;
  const disabled = outfit.equipped || locked || busy || (!outfit.owned && price > balance);
  const label = outfit.equipped ? "착용 중" : outfit.owned ? "적용하기" : locked ? "잠김" : `${money(price)}코인으로 구매`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
      onPress={outfit.owned ? onApply : onBuy}
      style={[grid.action, disabled && { backgroundColor: "#D7E3FB" }]}>
      {!locked && !outfit.owned && <CoinIcon size={19} />}
      {locked && <Ionicons name="lock-closed" size={16} color={colors.textSub} />}
      <T weight="700" color={disabled ? colors.textSub : colors.onBrand}>
        {locked || outfit.owned ? label : `${money(price)} 구매하기`}
      </T>
    </Pressable>
  );
}

function Grid({
  items,
  selected,
  onSelect,
  placeholders,
}: {
  items: Outfit[];
  selected?: string;
  onSelect: (id: string) => void;
  placeholders: string[];
}) {
  return (
    <View style={grid.wrap}>
      {items.map((o) => {
        const on = o.id === selected;
        const concealed = hidden(o);
        return (
          <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={o.name}
            accessibilityState={{ selected: on, disabled: concealed }} disabled={concealed}
            onPress={() => onSelect(o.id)} style={grid.cell}>
            {concealed ? <LockedOutfitThumbnail /> : (
              <View style={grid.thumb}>
                <Image source={outfitSource(o.id)} resizeMode="cover" style={grid.poster} />
                {on && <View style={grid.outline} />}
                {(on || (!o.owned && o.unlockLevel !== null)) && (
                  <View style={[grid.mark, on && { backgroundColor: colors.brand }]}>
                    <Ionicons name={on ? "checkmark" : "lock-closed"} size={14} color="#fff" />
                  </View>
                )}
              </View>
            )}
            <T size={13} weight="700" color={on ? colors.brand : colors.textSub} num>
              {o.owned ? (o.equipped ? "착용 중" : "보유 중") : concealed ? "출석 7일" :
                o.unlockLevel !== null ? "잠김" : <><CoinIcon size={14} /> {money(o.price ?? 0)}</>}
            </T>
          </Pressable>
        );
      })}
      {placeholders.map((caption, i) => (
        <View key={i} accessible accessibilityLabel={`준비 중인 코스튬, ${caption}`} style={grid.cell}>
          <LockedOutfitThumbnail />
          <T size={12} color={colors.textMuted}>{caption === "업데이트 예정" ? caption : "잠김"}</T>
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
  screen: { flex: 1, backgroundColor: colors.stage },
  header: { height: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  characters: { flexDirection: "row", paddingHorizontal: 16, gap: 6, paddingBottom: 4 },
  character: {
    flex: 1, minHeight: 46, borderRadius: 15, alignItems: "center",
    justifyContent: "center", backgroundColor: colors.card,
  },
  balance: { flexDirection: "row", gap: 5, alignItems: "center", borderRadius: 22, paddingHorizontal: 11, paddingVertical: 7, backgroundColor: colors.card },
  stage: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  preview: { width: "100%", height: "100%" },
  arrow: { borderRadius: 20, padding: 7, backgroundColor: "rgba(255,255,255,0.85)" },
  detail: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 20, flexDirection: "row", alignItems: "center", gap: 8 },
  action: { flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.brand, paddingHorizontal: 17, minHeight: 48, borderRadius: 16 },
  drawer: { flex: 1, backgroundColor: colors.card, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 16 },
  nav: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  tab: { paddingHorizontal: 3, paddingTop: 18, paddingBottom: 12, borderBottomWidth: 3, borderBottomColor: "transparent" },
  list: { gap: 20, paddingTop: 16, paddingBottom: 32 },
  wrap: { flexDirection: "row", flexWrap: "wrap", columnGap: "3.5%", rowGap: 18 },
  cell: { width: "31%", alignItems: "center", gap: 7 },
  thumb: { width: "100%", aspectRatio: 1.1, borderRadius: radius.soft, overflow: "hidden", backgroundColor: colors.stage },
  poster: { width: "100%", height: "100%" },
  outline: { ...StyleSheet.absoluteFill, borderWidth: 2, borderColor: colors.brand, borderRadius: radius.soft },
  mark: { position: "absolute", top: 6, right: 6, backgroundColor: "#344261AA", width: 20, height: 20,
    borderRadius: 10, alignItems: "center", justifyContent: "center" },
  shade: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(16, 24, 40, 0.64)" },
});
