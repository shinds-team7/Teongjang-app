/**
 * 2.x 서버 계약 확인용 Prism 목 서버. 3.x 화면은 기기 원장을 쓴다.
 *
 * npm run mock:api → http://localhost:4010/api/v1
 * Prism이 servers 경로를 생략하므로 임시 사본의 각 경로에 /api/v1을 붙인다.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const spec = path.join(__dirname, "..", "..", "docs", "contracts", "app-api.yaml");
const out = path.join(os.tmpdir(), "flexable-app-api.mock.yaml");

// paths 아래 경로 키(두 칸 들여쓰기 + '/')만 바꾼다
const text = fs
  .readFileSync(spec, "utf8")
  .replace(/^ {2}(\/[^\s:]*):/gm, "  /api/v1$1:")
  .replace(/^ {2}- url: \/api\/v1$/m, "  - url: /");
fs.writeFileSync(out, text);

// Windows에서 npx를 부르려면 셸이 필요하다. 셸에는 명령 문자열 하나로 넘긴다.
const prism = spawn(`npx --yes @stoplight/prism-cli@5.16.0 mock -p 4010 "${out}"`, {
  stdio: "inherit",
  shell: true,
});
prism.on("exit", (code) => process.exit(code ?? 0));
