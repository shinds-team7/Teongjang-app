import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, View } from "react-native";
import { T } from "@/components/ui";
import { colors, radius } from "@/theme";
import type { Category } from "./types";
import { CategoryIcon } from "./ui";

/**
 * 카테고리 고르기(아이콘 칸). 목록과 순서는 서버 `GET /categories?type=` 그대로다(사용자가 정한 순서, policies §7).
 * 거래 등록과 예정 지출 등록이 같이 쓴다. onAdd를 주면 목록 끝에 카테고리 칸과 같은 모양의 [+ 추가] 칸을 둔다
 * (파란 버튼이면 저장 버튼처럼 보여서 점선 칸으로 낮췄다).
 */
export function CategoryPicker({
  list,
  selected,
  onSelect,
  disabled,
  onAdd,
}: {
  list: Category[];
  selected: number | null;
  onSelect: (id: number) => void;
  disabled?: boolean;
  onAdd?: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {list.map((c) => (
        <Pressable
          key={c.id}
          disabled={disabled}
          accessibilityRole="radio"
          accessibilityLabel={c.name}
          accessibilityState={{ checked: selected === c.id }}
          aria-checked={selected === c.id}
          onPress={() => onSelect(c.id)}
          style={{
            width: "30%",
            padding: 12,
            gap: 6,
            alignItems: "center",
            borderRadius: radius.soft,
            backgroundColor: selected === c.id ? colors.brandSoft : "#fff",
            borderWidth: 1,
            borderColor: selected === c.id ? colors.brand : colors.line,
          }}
        >
          <CategoryIcon icon={c.icon} color={c.color} />
          <T size={13} style={{ textAlign: "center" }}>
            {c.name}
          </T>
        </Pressable>
      ))}
      {onAdd && (
        <Pressable
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="+ 추가"
          onPress={onAdd}
          style={({ pressed }) => ({
            width: "30%",
            padding: 12,
            gap: 6,
            alignItems: "center",
            borderRadius: radius.soft,
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: colors.borderInput,
            backgroundColor: pressed ? colors.sunken : "#fff",
          })}
        >
          <Ionicons name="add" size={22} color={colors.textSub} />
          <T size={13} color={colors.textSub} style={{ textAlign: "center" }}>
            추가
          </T>
        </Pressable>
      )}
    </View>
  );
}
