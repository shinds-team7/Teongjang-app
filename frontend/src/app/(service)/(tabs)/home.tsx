import { HomeScreen } from "@/service/HomeScreen";
import { useSession } from "@/service/Session";
import { QuickBudget } from "@/service/QuickBudget";

export default function Home() {
  return useSession().user?.onboarded ? <HomeScreen /> : <QuickBudget />;
}
