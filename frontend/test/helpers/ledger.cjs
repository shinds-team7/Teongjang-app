const { loadTs } = require("./load-ts.cjs");
const { Ledger } = loadTs("local/ledger.ts");

// Keep the supplied clock and transaction queue across all operations on this instance.
function openLedger(store, clock = Date.now) {
  const ledger = new Ledger(store, clock);
  const run = async (operation) => structuredClone(await store.run(() => operation(ledger)));
  return { run, ledger };
}

module.exports = { openLedger };
