const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const ts = require("typescript");

const cache = {};
function load(file) {
  file = path.resolve(__dirname, "../src/service", file);
  if (cache[file]) return cache[file];
  const exports = {};
  cache[file] = exports;
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      exports,
      Date,
      require: (name) => load(path.resolve(path.dirname(file), name + ".ts")),
    },
  );
  return exports;
}
const { parseCardNotice } = load("paymentNotifications/cards.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));
const notice = (body, postedAt, title = "") => ({
  id: "a".repeat(64),
  title,
  body,
  postedAt: Date.parse(postedAt),
  prepared: "",
});

// 2026-11-14 외부 조사의 공개 SMS 예시 모양(이름·가맹점·번호는 가짜 값으로 바꿈).
// 실제 앱 푸시 원문을 받으면 그 모양을 여기에 더하고 파서를 고친다.
test("삼성카드: 줄바꿈 형식(머리에 카드 끝번호, 일시·금액·할부·가맹점이 각 줄)", () => {
  const n = notice(
    "[Web발신]\n삼성가족카드승인1234\n03/24 18:45\n10,000원\n일시불\n가상우동",
    "2026-03-24T18:45:20+09:00",
  );
  assert.deepEqual(plain(parseCardNotice("SAMSUNG", n)), {
    approval: {
      title: "가상우동",
      amount: 10000,
      occurredAt: "2026-03-24T18:45:00+09:00",
    },
  });
});

test("현대카드: 일시가 없으면 받은 시각, 누적 금액은 결제 금액이 아님, [현대카드 Zero] 승인 머리도 받음", () => {
  const body =
    "[Web발신]\n[현대카드]-승인\n김*수님\n1,500원(일시불)\n가상익스프레스신림\n누적:354,220원";
  assert.deepEqual(
    plain(
      parseCardNotice("HYUNDAI", notice(body, "2026-11-14T12:30:40+09:00")),
    ),
    {
      approval: {
        title: "가상익스프레스신림",
        amount: 1500,
        occurredAt: "2026-11-14T12:30:00+09:00",
      },
    },
  );
  const zero = body.replace("[현대카드]-승인", "[현대카드 Zero] 승인");
  assert.equal(
    parseCardNotice("HYUNDAI", notice(zero, "2026-11-14T12:30:40+09:00"))
      .approval.title,
    "가상익스프레스신림",
  );
});

test("KB국민카드: 머리·이름 다음 일시·금액·가맹점·누적 순서(조사 자료의 순서 설명대로 만든 가정 형식)", () => {
  const n = notice(
    "KB국민카드 1*2*\n정*욱님\n11/14 09:05\n4,500원 일시불\n가상커피\n누적 50,000원",
    "2026-11-14T09:05:30+09:00",
  );
  assert.deepEqual(plain(parseCardNotice("KB", n)), {
    approval: {
      title: "가상커피",
      amount: 4500,
      occurredAt: "2026-11-14T09:05:00+09:00",
    },
  });
});

test("롯데카드: 한 줄 형식(머리 괄호 안 번호, 금액·할부·일시·가맹점·누적)", () => {
  const n = notice(
    "롯데OO(1*2*) 75,000원 일시불 08/16 10:30 가상백화점 본점 누적 754,000원",
    "2026-08-16T10:30:05+09:00",
  );
  assert.deepEqual(plain(parseCardNotice("LOTTE", n)), {
    approval: {
      title: "가상백화점 본점",
      amount: 75000,
      occurredAt: "2026-08-16T10:30:00+09:00",
    },
  });
});

test("NH농협카드: 줄마다 마침표가 붙는 형식(농협BC 공개 SMS 예시), 누적금액은 결제 금액이 아님", () => {
  const n = notice(
    [
      "[Web발신]",
      "농협BC(1*2*)홍*동님.",
      "04/14 11:51.",
      "일시불81,400원.",
      "누적금액679,780원.",
      "가상버거 판교점",
    ].join("\n"),
    "2026-04-14T11:51:30+09:00",
  );
  assert.deepEqual(plain(parseCardNotice("NH", n)), {
    approval: {
      title: "가상버거 판교점",
      amount: 81400,
      occurredAt: "2026-04-14T11:51:00+09:00",
    },
  });
});

test("NH농협: 은행 계좌 출금 알림과 승인 취소는 기록하지 않는다", () => {
  const at = "2026-11-03T17:43:30+09:00";
  for (const lines of [
    [
      "[Web발신]",
      "농협 출금2,500원",
      "11/03 17:43 301-****-1234-56 가상PC 잔액5,428원",
    ],
    [
      "[Web발신]",
      "농협BC(1*2*)홍*동님.",
      "11/03 17:43.",
      "승인취소 2,500원.",
      "가상PC",
    ],
  ])
    assert.equal(
      parseCardNotice("NH", notice(lines.join("\n"), at)).approval,
      undefined,
      lines.join(" / "),
    );
});

test("할부·제목 줄에 카드사 이름이 있어도 읽는다", () => {
  const n = notice(
    "삼성카드승인1234\n11/14 19:00\n120,000원\n3개월\n가상전자",
    "2026-11-14T19:00:30+09:00",
    "삼성카드",
  );
  assert.equal(parseCardNotice("SAMSUNG", n).approval.amount, 120000);
});

test("취소·해외·다른 카드사·금액 여러 개·누적만·가맹점 불명확·오래된 일시는 기록하지 않는다", () => {
  const ok =
    "[현대카드]-승인\n김*수님\n1,500원(일시불)\n가상가게\n누적:354,220원";
  const at = "2026-11-14T12:30:40+09:00";
  for (const [brand, body] of [
    ["HYUNDAI", ok.replace("승인", "승인취소")],
    ["HYUNDAI", ok + "\n해외 USD"],
    ["SAMSUNG", ok],
    ["HYUNDAI", ok + "\n2,000원"],
    ["HYUNDAI", ok.replace("1,500원(일시불)", "누적 1,500원")],
    ["HYUNDAI", ok.replace("가상가게", "가상가게\n추가 안내 문구")],
    ["HYUNDAI", ok + "\n11/10 12:00"],
  ])
    assert.equal(
      parseCardNotice(brand, notice(body, at)).approval,
      undefined,
      `${brand} ${body}`,
    );
});

test("문자 승인 9종과 민감·모호한 문자 제외", () => {
  const { parsePaymentMessage } = load("paymentNotifications/cards.ts");
  const parse = body => parsePaymentMessage(body, Date.parse("2026-12-15T12:31:00+09:00"));
  const sample = "[Web발신]\n신한카드승인\n12/15 12:30\n5,000원\n가상카페\n누적 15,000원";
  for (const brand of ["신한","삼성","현대","KB국민","롯데","NH농협","하나","우리","BC"]) {
    assert.deepEqual(plain(parse(sample.replace("신한", brand)).approval), {
      amount: 5000, title: "가상카페", occurredAt: "2026-12-15T12:30:00+09:00"
    });
  }
  for (const suffix of ["광고","취소","인증번호","이체","해외","12,000원","우리카드","OTP"]) {
    assert.equal(parse(sample + "\n" + suffix).approval, undefined);
  }
});

// 가상 문구(실제 금융사 원문 아님)로 확인하는 안전 규칙. 실제 원문을 받으면 위 브랜드별 테스트에 더한다.
test("가상 문구: 체크·할부는 읽고, 취소·환불·외화·카드대금·계좌 잔액·광고·인증·여러 건은 기록하지 않는다", () => {
  const { parsePaymentMessage } = load("paymentNotifications/cards.ts");
  const parse = body => parsePaymentMessage(body, Date.parse("2026-12-15T12:31:00+09:00"));
  const read = [
    ["[Web발신]\n신한카드(1234)승인\n김*수님\n12/15 12:30\n체크 5,000원\n가상카페", 5000, "가상카페"],
    ["[Web발신]\nKB국민카드 체크승인\n김*수님\n12/15 12:30\n5,000원\n가상카페\n잔액 120,000원", 5000, "가상카페"],
    ["[Web발신]\n삼성카드승인\n12/15 12:30\n300,000원 3개월\n가상전자", 300000, "가상전자"],
    ["[Web발신]\n신한카드승인\n12/15 12:30\n5,000원\n가상카페\n결제예정금액 300,000원", 5000, "가상카페"],
  ];
  for (const [body, amount, title] of read) {
    const approval = plain(parse(body).approval);
    assert.equal(approval?.amount, amount, body);
    assert.equal(approval?.title, title, body);
  }
  for (const body of [
    "[Web발신]\n신한카드 부분취소\n12/15 12:30\n2,000원\n가상카페",
    "[Web발신]\n삼성카드 환불\n12/15 12:30\n5,000원\n가상카페",
    "[Web발신]\n현대카드승인\n12/15 12:30\n15,000원\nAMAZON.COM USD 10.50",
    "[Web발신]\nKB국민카드승인\n12/15 12:30\n13,500원\nSTEAM 미화 10.00",
    "[Web발신]\n롯데카드\n12/15 12:30\n누적 150,000원",
    "[Web발신]\nNH농협 입출금\n12/15 12:30\n출금 50,000원\n잔액 1,200,000원",
    "[Web발신]\n신한카드 결제대금 출금\n12/15 12:30\n450,000원",
    "[Web발신]\n현대카드 12월 결제금액 안내\n12/15 12:30\n450,000원",
    "(광고)[신한카드] 12/15 12:30 5,000원 할인 이벤트 승인",
    "[Web발신]\n[신한카드] 인증번호 123456\n12/15 12:30",
    "[Web발신]\n신한카드승인\n12/15 12:30\n5,000원\n가상카페\n[Web발신]\n신한카드승인\n12/15 12:31\n5,000원\n가상카페",
  ])
    assert.equal(parse(body).approval, undefined, body);
  // 가게 이름에 흔한 말은 외화로 보지 않는다
  assert.equal(plain(parse("[Web발신]\n신한카드승인\n12/15 12:30\n6,000원\n파운드케이크").approval)?.title, "파운드케이크");
});
