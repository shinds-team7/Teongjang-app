import { runLedger, store } from "@/local";
import { runOperation } from "./api/client";

export function getProfile() {
  return runOperation("/me", {}, () => runLedger((ledger) => ledger.me()));
}

export function wipeRecords() {
  return runOperation("/me", { method: "DELETE" }, () => store.wipe());
}
