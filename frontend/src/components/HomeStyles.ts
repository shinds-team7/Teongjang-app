import { StyleSheet } from "react-native";
import { colors, radius } from "@/theme";

export const styles = StyleSheet.create({
  hero: {
    minHeight: 160,
    flexGrow: 1,
    backgroundColor: colors.brand,
    borderRadius: radius.soft,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  // Nothing left to spend today: the panel turns navy ink instead of red (design system: no red on the hero).
  heroEmpty: { backgroundColor: colors.text },
  heroDetails: {
    alignSelf: "flex-end",
    marginTop: "auto",
    minHeight: 44,
    justifyContent: "center",
  },
  heroChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.4)",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  heroTop: {
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroFoot: {
    marginTop: "auto",
    paddingTop: 8,
    minHeight: 30,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.22)",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});
