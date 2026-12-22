// Only the explicitly named month/day survives the conversation.
export const DAY_KEY = "mate.anniversaries";
type SavedDay = { name: string; month: number; day: number };
const namePattern = /^[가-힣a-zA-Z0-9]{0,12}(생일|기념일)$/;

export function personalDay(text: string, stored: string | null) {
  const compact = text.replace(/\s/g, "");
  if (!/생일|기념일/.test(compact)) return null;
  const days: SavedDay[] = stored ? JSON.parse(stored) : [];
  const save = compact.match(/^(.+?(?:생일|기념일))(?:은|는|을|를)?(\d{1,2})월(\d{1,2})일(?:로|이야|이니까)?[,.]?(?:기억|저장)해줘[.!]?$/);
  if (save && namePattern.test(save[1])) {
    const name = save[1], month = +save[2], day = +save[3];
    const d = new Date(Date.UTC(2000, month - 1, day));
    if (d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) return { reply: "월과 일을 다시 확인해 주세요." };
    const next = [{ name, month, day }, ...days.filter(x => x.name !== name)];
    if (next.length > 16) return { reply: "저장한 기념일이 16개예요. 먼저 하나를 지워 주세요." };
    return { value: JSON.stringify(next), reply: name + "을 " + month + "월 " + day + "일로 이 기기에 기억했어요." };
  }
  const item = days.filter(x => compact.startsWith(x.name)).sort((a,b) => b.name.length - a.name.length)[0];
  if (item && /^(을|를)?(잊어|지워|삭제해)줘[.!]?$/.test(compact.slice(item.name.length))) {
    return { value: JSON.stringify(days.filter(x => x !== item)), reply: item.name + " 날짜를 지웠어요." };
  }
  if (/기억해|저장해/.test(compact)) return { reply: "예를 들어 ‘엄마 생일은 5월 8일로 기억해 줘’라고 해 주세요." };
  if (/\d+월\d+일/.test(compact)) return null;
  if (item) return { question: item.month + "월 " + item.day + "일" + compact.slice(item.name.length) };
  if (/얼마|예산|써도|예정/.test(compact)) return { reply: "기념일이 몇 월 며칠인지 알려 주세요. 날짜를 저장하려면 ‘내 생일은 5월 8일로 기억해 줘’처럼 말해 주세요." };
  return null;
}
