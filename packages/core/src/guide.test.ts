import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPONENT_GUIDE,
  COMPONENT_GUIDE_SUMMARY,
  COMPONENT_META,
  COMPONENT_NAMES,
  COMPONENT_SCHEMAS,
  parseNote,
  propsTable,
  variantExample,
  type ComponentBlock,
} from "./index.js";

function firstComponent(markdown: string): ComponentBlock {
  const parsed = parseNote(markdown);
  assert.deepEqual(parsed.errors, []);
  const block = parsed.blocks.find((b) => b.type === "component");
  assert.ok(block && block.type === "component");
  return block;
}

test("every registered component has metadata with at least one example", () => {
  for (const name of COMPONENT_NAMES) {
    const meta = COMPONENT_META[name];
    assert.ok(meta, `${name} has no metadata`);
    assert.equal(meta.name, name);
    assert.ok(meta.summary.length > 0, `${name} has no summary`);
    assert.ok(meta.bodyNote.length > 0, `${name} has no body note`);
    assert.ok(meta.examples.length >= 1, `${name} has no examples`);
  }
});

test("every example parses and validates cleanly", () => {
  for (const name of COMPONENT_NAMES) {
    for (const [i, example] of COMPONENT_META[name].examples.entries()) {
      const parsed = parseNote(example);
      assert.deepEqual(parsed.errors, [], `${name} example ${i} failed validation`);
      const blocks = parsed.blocks.filter((b) => b.type === "component");
      assert.equal(blocks.length, 1, `${name} example ${i} did not parse as one component`);
      assert.equal(blocks[0]!.name, name);
    }
  }
});

test("text-component examples carry no info-string props the schema rejects", () => {
  // parseNote validates schema props; also confirm the props survived (renderer gets them).
  const block = firstComponent(COMPONENT_META.callout.examples[0]!);
  assert.equal(block.props?.tone, "warning");
  assert.equal(block.props?.title, "Heads up");
});

test("props table is generated from the schema (type, required, description, default)", () => {
  const rows = propsTable(COMPONENT_SCHEMAS.callout);
  const tone = rows.find((r) => r.name === "tone");
  assert.ok(tone);
  assert.equal(tone.required, false);
  assert.equal(tone.default, "info");
  assert.deepEqual(tone.enum, ["info", "tip", "warning", "danger", "note"]);
  assert.ok(tone.description);

  const chart = propsTable(COMPONENT_SCHEMAS.chart);
  assert.deepEqual(chart.find((r) => r.name === "type")?.enum, ["bar", "line", "area", "pie"]);
  assert.equal(chart.find((r) => r.name === "x")?.required, true);

  const decision = propsTable(COMPONENT_SCHEMAS.decision);
  assert.equal(decision.find((r) => r.name === "question")?.required, true);
  assert.equal(decision.find((r) => r.name === "rationale")?.required, false);

  const timelineItem = propsTable(COMPONENT_SCHEMAS.timeline).find((r) => r.name === "items");
  assert.equal(timelineItem?.type, "{date?, title, body?, status?}[]");
});

test("every documented prop of every component has a description", () => {
  for (const name of COMPONENT_NAMES) {
    const derived = COMPONENT_META[name].derivedProps ?? [];
    for (const row of propsTable(COMPONENT_SCHEMAS[name])) {
      if (derived.includes(row.name)) continue;
      assert.ok(row.description, `${name}.${row.name} has no description`);
    }
  }
});

test("variant swaps keep the example valid and set the prop", () => {
  for (const value of ["info", "tip", "warning", "danger", "note"]) {
    const md = variantExample(COMPONENT_META.callout.examples[0]!, "tone", value);
    assert.ok(md);
    assert.equal(firstComponent(md).props?.tone, value);
  }
  for (const value of ["bar", "line", "area", "pie"]) {
    const md = variantExample(COMPONENT_META.chart.examples[0]!, "type", value);
    assert.ok(md);
    assert.equal(firstComponent(md).props?.type, value);
  }
  assert.equal(variantExample(COMPONENT_META.columns.examples[0]!, "count", 3), null);
});

test("the generated guide covers every component, its props and its examples", () => {
  for (const name of COMPONENT_NAMES) {
    const meta = COMPONENT_META[name];
    assert.ok(COMPONENT_GUIDE.includes(`### ${name} — ${meta.summary}`), `${name} missing from guide`);
    assert.ok(COMPONENT_GUIDE_SUMMARY.includes(`- ${name} (`), `${name} missing from summary`);
    for (const example of meta.examples) {
      assert.ok(COMPONENT_GUIDE.includes(example), `${name} example missing from guide`);
    }
    for (const row of propsTable(COMPONENT_SCHEMAS[name])) {
      if ((meta.derivedProps ?? []).includes(row.name)) continue;
      assert.ok(COMPONENT_GUIDE.includes(`\`${row.name}\``), `${name}.${row.name} missing from guide`);
    }
  }
});
