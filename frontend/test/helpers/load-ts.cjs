// Loads a TypeScript module from src/ for node:test, resolving relative and "@/" imports recursively.
// External packages come from the `modules` map (stubs); anything else is an error.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const SRC = path.resolve(__dirname, "../../src");

function resolveFile(base) {
  for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
    const file = base + ext;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  throw new Error("Cannot resolve " + base);
}

// UI tests can require explicit stubs even for local imports.
function loadTs(entry, modules = {}, { stubsOnly = false } = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    const req = (name) => {
      if (name in modules) return modules[name];
      if (!stubsOnly && name.startsWith(".")) return load(resolveFile(path.resolve(path.dirname(file), name)));
      if (!stubsOnly && name.startsWith("@/")) return load(resolveFile(path.join(SRC, name.slice(2))));
      throw new Error("Module not stubbed: " + name + " (from " + path.relative(SRC, file) + ")");
    };
    vm.runInNewContext(js, {
      exports: module.exports,
      module,
      require: req,
      console,
      Date,
      Math,
      BigInt,
      Promise,
      setTimeout,
      clearTimeout,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      JSON,
      Map,
      Set,
      Array,
      Number,
      String,
      Object,
      Error,
      RangeError,
      TypeError,
    });
    return module.exports;
  }
  return load(resolveFile(path.resolve(SRC, entry)));
}

module.exports = { loadTs, SRC };
