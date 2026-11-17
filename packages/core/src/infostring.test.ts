import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInfoString, serializeInfoString } from "./infostring.js";

test("parses names, bare values and quoted values with escapes", () => {
  const r = parseInfoString('callout id=c1 tone=warning title="Heads \\"up\\" \\\\ now" flag');
  assert.equal(r.name, "callout");
  assert.deepEqual(r.attrs, { id: "c1", tone: "warning", title: 'Heads "up" \\ now', flag: "" });
  assert.equal(r.tokens[0]!.key, "id");
  assert.equal(r.tokens[0]!.start, 8);
  assert.equal(r.tokens[0]!.end, 13);
  assert.equal(r.tokens[2]!.quoted, true);
  assert.equal(r.tokens[3]!.bare, true);
});

test("handles leading whitespace, empty strings and unterminated quotes", () => {
  assert.equal(parseInfoString("").name, "");
  const r = parseInfoString("  decision   id=d1");
  assert.equal(r.name, "decision");
  assert.equal(r.nameStart, 2);
  assert.equal(r.nameEnd, 10);
  assert.deepEqual(parseInfoString('callout title="open').attrs, { title: "open" });
  assert.equal(parseInfoString("id=c1").name, "");
});

test("serializes deterministically with id first and quoting where needed", () => {
  assert.equal(
    serializeInfoString("callout", {
      tone: "warning",
      title: 'Say "hi" there',
      id: "c1",
      empty: "",
      n: 2,
      skip: undefined,
    }),
    'callout id=c1 tone=warning title="Say \\"hi\\" there" empty="" n=2',
  );
  const round = parseInfoString(serializeInfoString("x", { a: "b c", d: 'e"f' }));
  assert.deepEqual(round.attrs, { a: "b c", d: 'e"f' });
});

test("accepts single-quoted values and serializes them with double quotes", () => {
  const p = parseInfoString("callout tone='tip' title='It\\'s fine'");
  assert.deepEqual(p.attrs, { tone: "tip", title: "It's fine" });
  assert.equal(serializeInfoString("callout", p.attrs), 'callout tone=tip title="It\'s fine"');
});
