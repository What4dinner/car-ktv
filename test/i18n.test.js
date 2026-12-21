import test from "node:test";
import assert from "node:assert/strict";
import { STRINGS, pickLang, translate } from "../public/js/i18n.js";

test("中英文的条目一一对应，且都不为空", () => {
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.zh).sort());
  for (const lang of ["zh", "en"]) for (const [k, v] of Object.entries(STRINGS[lang])) assert.ok(v.trim(), `${lang}.${k}`);
});
test("占位符在两种语言里一致", () => {
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(STRINGS.zh)) assert.equal(holes(STRINGS.en[k]), holes(STRINGS.zh[k]), k);
});
test("填入占位符", () => {
  assert.equal(translate("en", "cidLength", { n: 5 }), STRINGS.en.cidLength.replace("{n}", "5"));
});
test("没有的条目返回键名，方便发现遗漏", () => assert.equal(translate("en", "nope"), "nope"));
test("选择语言：记住的优先，其次浏览器语言", () => {
  assert.equal(pickLang("en", ["zh-CN"]), "en");
  assert.equal(pickLang(null, ["zh-TW", "en"]), "zh");
  assert.equal(pickLang(null, ["de-DE", "en-US"]), "en");
  assert.equal(pickLang("xx", []), "en");
});
