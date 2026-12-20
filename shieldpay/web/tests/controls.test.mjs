import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const routes = read("app/[[...route]]/page.tsx");
const pages = new Set(JSON.parse(routes.match(/const views = new Set\((\[[^;]+\])\)/)[1]));
const files = readdirSync(new URL("../components/", import.meta.url), {recursive:true})
  .filter(name => name.endsWith(".tsx")).map(name => "components/" + name);
const anchors = new Set();
const links = [];
let buttons = 0, forms = 0;

for (const file of files) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  assert.deepEqual(source.parseDiagnostics.map(issue => issue.messageText), [], file);
  function visit(node, inForm = false) {
    const tag = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
    if (tag) {
      const name = tag.tagName.getText();
      const where = file + ":" + (source.getLineAndCharacterOfPosition(tag.getStart()).line + 1);
      const props = new Map(tag.attributes.properties.filter(ts.isJsxAttribute)
        .map(attr => [attr.name.getText(), attr.initializer]));
      const literal = key => props.get(key) && ts.isStringLiteral(props.get(key)) ? props.get(key).text : undefined;
      if (literal("id")) anchors.add(literal("id"));
      if (name === "form") {
        assert.ok(props.has("onSubmit") || props.has("action"), where + " missing submit handler");
        inForm = true;
        forms++;
      }
      if (["button","Button"].includes(name) && file !== "components/ui/button.tsx") {
        const submit = inForm && (literal("type") === "submit" || (name === "button" && !props.has("type")));
        assert.ok(submit || props.has("onClick"), where + " disconnected button");
        assert.doesNotMatch(props.get("onClick")?.getText() ?? "", /=>\s*(?:\{\s*\}|null|undefined)\s*\}$/, where);
        buttons++;
      }
      if (["Link","a"].includes(name)) {
        const href = props.get("href");
        assert.ok(href && !/^["'](?:#?|javascript:.*)["']$/i.test(href.getText()), where + " empty link");
        links.push([literal("href"), where]);
      }
    }
    ts.forEachChild(node, child => visit(child, inForm));
  }
  visit(source);
}
for (const [href, where] of links) {
  if (href?.startsWith("#")) assert.ok(anchors.has(href.slice(1)), where + " missing anchor " + href);
  if (href?.startsWith("/app/")) assert.ok(pages.has(href.slice(5)), where + " unknown view " + href);
}
const app = read("components/shieldpay.tsx");
for (const page of pages) assert.ok(app.includes('id:"' + page + '"'), "missing navigation for " + page);
assert.ok(buttons && forms && links.length);
console.log("ShieldPay control contracts verified", { buttons, forms, links: links.length, pages: pages.size });
