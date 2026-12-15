import { useUpdatingNotice } from "./UpdatingNotice";
import type { StatementImport } from "./types";

/** 저장 결과를 한 문장으로. 건너뛴 거래가 있으면 이유와 함께 덧붙인다. */
export function statementResultText(r: StatementImport) {
  const parts = [`거래내역서에서 거래 ${r.imported}건을 저장했어요`];
  if (r.duplicates > 0) parts.push(`이미 있는 ${r.duplicates}건은 건너뛰었어요`);
  if (r.afterBalance > 0)
    parts.push(`입력한 잔액 이후의 ${r.afterBalance}건은 넣지 않았어요`);
  return parts.join(". ");
}

/**
 * 거래내역서 PDF 등록. 3.0에서는 서버가 없어 PDF를 읽을 곳이 없으므로 누르면 "업데이트 중" 안내만 띄운다.
 * 기기 안에서 읽는 방식으로 돌아오면 이 훅의 start만 바꾸면 된다(statementForm·statementCache는 그때 다시 쓴다).
 */
export function useStatementImport(_: {
  onDone: (result: StatementImport) => void;
  onError: (message?: string) => void;
}) {
  const notice = useUpdatingNotice("거래내역서 PDF 등록");
  return { start: notice.open, busy: false, modal: notice.modal };
}
