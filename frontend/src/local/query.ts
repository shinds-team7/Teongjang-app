// Query string reader (React Native's URLSearchParams lacks get()).
export class Query {
  private values = new Map<string, string>();
  constructor(query: string) {
    for (const part of query.split("&")) {
      if (!part) continue;
      const i = part.indexOf("=");
      const key = decode(i < 0 ? part : part.slice(0, i));
      if (!this.values.has(key)) this.values.set(key, decode(i < 0 ? "" : part.slice(i + 1)));
    }
  }
  get(key: string): string | null {
    return this.values.get(key) ?? null;
  }
}
function decode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}
