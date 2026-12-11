import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync(new URL("../web/page.html", import.meta.url), "utf8");
writeFileSync(new URL("../src/page.generated.ts", import.meta.url), `// Generated from web/page.html by scripts/build-page.mjs. Do not edit.\nexport const PAGE_HTML = ${JSON.stringify(html)};\n`);
console.log("page.generated.ts written", html.length, "bytes");
