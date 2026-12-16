import { BudgetSettingsScreen } from "@/service/BudgetSettingsScreen";
import { useSession } from "@/service/Session";
import { Redirect } from "expo-router";
export default function Settings() {
  return useSession().user?.onboarded ? <BudgetSettingsScreen /> : <Redirect href="/home" />;
}
