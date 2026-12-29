// Stream only benchmark counters. Never save raw device logs.
const readline = require("node:readline");
const rows = [];
const input = readline.createInterface({ input: process.stdin });
input.on("line", (line) => {
  const match = line.match(/MateEval[^{}]*(\{[^{}]+\})/);
  if (!match) return;
  let row;
  try {
    row = JSON.parse(match[1].replace(/\\\"/g, '"'));
  } catch {
    return;
  }
  if (row.index === 0) rows.length = 0;
  if (row.index !== rows.length || typeof row.ok !== "boolean") return;
  rows.push(row);
  if (rows.length === rows[0].total) input.close();
});
input.on("close", () => {
  if (!rows.length) {
    console.error("No MateEval samples starting at index 0");
    process.exitCode = 1;
    return;
  }
  const fraction = (key) => {
    const valid = rows.filter((r) => typeof r[key] === "boolean");
    return valid.filter((r) => r[key]).length + "/" + valid.length;
  };
  const timing = (key) => {
    const values = rows.map((r) => r[key]).sort((a, b) => a - b);
    return { medianMs: values[Math.ceil(values.length / 2) - 1], p95Ms: values[Math.ceil(values.length * 0.95) - 1] };
  };
  console.log(
    JSON.stringify(
      {
        batch: rows[0].batch,
        complete: rows.length === rows[0].total,
        matches: fraction("ok"),
        skippedNano: fraction("skipped"),
        modelIntent: fraction("intentOK"),
        focus: fraction("focusOK"),
        periodStart: fraction("periodOK"),
        date: fraction("dateOK"),
        amount: fraction("amountOK"),
        askedAgain: fraction("ask"),
        parseFailures: rows.reduce((sum, r) => sum + r.broken, 0),
        droppedComments: fraction("dropped"),
        firstVisible: timing("first"),
        overall: timing("ms"),
        failedIndices: rows.filter((r) => !r.ok).map((r) => r.sourceIndex ?? r.index),
      },
      null,
      2,
    ),
  );
  if (rows.length !== rows[0].total) process.exitCode = 2;
});
