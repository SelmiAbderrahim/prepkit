import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// T1: source-boundary guard, deliberately stronger than key-name checks on
// sink calls. Credential identifiers are prohibited outside the one browser
// transport. That transport may not import server code or call persistence,
// logs, telemetry, or unapproved networking. No claim of general taint analysis.
const browser = "src/lib/prepkit/interview-browser.ts";
const files = [];
function walk(dir) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) walk(file);
    else if (
      /\.tsx?$/.test(file) &&
      !/\.(test|spec)\./.test(file) &&
      !file.startsWith("src/test/")
    )
      files.push(file);
  }
}
walk("src");
const failures = [];

// The opt-in "keep for this tab" vault and the OAuth PKCE verifier are the
// only storage the browser transport may touch (byok-ai.md: browser memory
// or sessionStorage). A call passes only when it is a direct
// `window.sessionStorage.getItem/setItem/removeItem`, its first argument is
// one of these string literals, and it sits inside a function declaration
// whose name starts with `tabVault`. Never localStorage, never another key.
const TAB_VAULT_KEYS = new Set(["prepkit.byok.tab", "prepkit.byok.pkce"]);
function tabVaultCall(node, tree) {
  if (
    !/^window\.sessionStorage\.(getItem|setItem|removeItem)$/.test(
      node.expression.getText(tree),
    )
  )
    return false;
  const [first] = node.arguments;
  if (!first || !ts.isStringLiteral(first) || !TAB_VAULT_KEYS.has(first.text))
    return false;
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionDeclaration(parent))
      return Boolean(parent.name && /^tabVault/.test(parent.name.text));
    if (ts.isFunctionLike(parent)) return false;
  }
  return false;
}

// Prompt 67 (F0.5): the AI SDK reaches a provider with a credential, so only
// the browser transport may load it. Covers static, type-only, re-export,
// dynamic and require forms, and package subpaths.
const AI_SDK = /^(?:ai|@ai-sdk\/[^/]+)(?:\/|$)/;
function loadsAiSdk(node) {
  const specifier =
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
        ? node.argument.literal
        : ts.isExternalModuleReference(node)
          ? node.expression
          : ts.isCallExpression(node) &&
              (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
                (ts.isIdentifier(node.expression) &&
                  node.expression.text === "require"))
            ? node.arguments[0]
            : undefined;
  return Boolean(
    specifier &&
      ts.isStringLiteralLike(specifier) &&
      AI_SDK.test(specifier.text),
  );
}

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const interviewScope =
    file.includes("interview") || file.endsWith("db/schema.ts");
  function visit(node) {
    if (file !== browser && loadsAiSdk(node))
      failures.push(`${file}: AI SDK import outside browser transport`);
    if (
      file !== browser &&
      (ts.isIdentifier(node) || ts.isStringLiteral(node)) &&
      (/^(providerKey|providerCredential)$/i.test(node.text) ||
        (interviewScope && /^apiKey$/i.test(node.text)))
    )
      failures.push(`${file}: credential identifier outside browser transport`);
    if (
      file === browser &&
      ts.isImportDeclaration(node) &&
      /server|redis|cache|logger|analytics|telemetry|storage/.test(
        node.moduleSpecifier.text,
      )
    )
      failures.push(`${file}: prohibited import`);
    if (
      file === browser &&
      ts.isCallExpression(node) &&
      /console\.|logger\.|localStorage|sessionStorage|\.setItem|\.insert|\.update|sendBeacon|XMLHttpRequest|WebSocket|\.emit|\.track|\.trace/.test(
        node.expression.getText(tree),
      ) &&
      !tabVaultCall(node, tree)
    )
      failures.push(`${file}: prohibited sink`);
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
const transport = fs.readFileSync(browser, "utf8");
for (const marker of [
  'redirect: "error"',
  'credentials: "omit"',
  "isEnabled: false",
  "recordInputs: false",
  "recordOutputs: false",
  'typeof window === "undefined"',
]) {
  if (!transport.includes(marker))
    failures.push(`browser transport missing ${marker}`);
}
if (failures.length) {
  for (const failure of new Set(failures)) console.error(failure);
  process.exit(1);
}
console.log("Interview credential boundary guard passed");
