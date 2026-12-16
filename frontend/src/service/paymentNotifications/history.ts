import { parsePaymentMessage } from "./cards";
import type { ImportCandidate } from "../receiptImport/parse";

export function approvalHistory(messages: { id: string; postedAt: number; body: string }[]) {
  const items: ImportCandidate[] = [];
  const seen = new Set<string>();
  for (const { id, postedAt, body } of messages) {
    const { approval } = parsePaymentMessage(body, postedAt);
    if (!approval || !/^[a-f0-9]{64}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const { title, amount, occurredAt } = approval;
    const duplicate = items.some(c => c.amount === amount &&
      Math.abs(Date.parse(c.approvedAt!) - Date.parse(occurredAt)) < 180000);
    items.push({ title, amount, date: occurredAt.slice(0, 10), type: "EXPENSE", balance: null,
      ownTransfer: false, refund: false, approvedAt: occurredAt, smsKey: id,
      review: duplicate ? ["비슷한 시각에 같은 금액의 문자가 있어요"] : [] });
  }
  return items;
}
