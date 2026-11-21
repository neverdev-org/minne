import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  COMPONENT_GUIDE,
  COMPONENT_GUIDE_SUMMARY,
  COMPONENT_META,
  COMPONENT_NAMES,
  COMPONENT_SCHEMAS,
  STAT_TONE_ALIASES,
  parseNote,
  propsTable,
  rootProp,
  variantExample,
  type Block,
  type ComponentBlock,
} from "./index.js";

function firstComponent(markdown: string): ComponentBlock {
  const parsed = parseNote(markdown);
  assert.deepEqual(parsed.errors, []);
  const block = parsed.blocks.find((b) => b.type === "component");
  assert.ok(block && block.type === "component");
  return block;
}

function walk(blocks: Block[]): Block[] {
  return blocks.flatMap((b) => [b, ...(b.type === "component" && b.children ? walk(b.children) : [])]);
}

/** Rows an author writes: derived body props (and their fields) hidden. */
function documentedRows(name: (typeof COMPONENT_NAMES)[number]) {
  const derived = COMPONENT_META[name].derivedProps ?? [];
  return propsTable(COMPONENT_SCHEMAS[name]).filter((r) => !derived.includes(rootProp(r.name)));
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

test("every example parses to blocks with no error and renders its component", () => {
  for (const name of COMPONENT_NAMES) {
    let produced = 0;
    for (const [i, example] of COMPONENT_META[name].examples.entries()) {
      const parsed = parseNote(example);
      assert.deepEqual(parsed.errors, [], `${name} example ${i} failed validation`);
      for (const block of walk(parsed.blocks)) {
        assert.equal(
          block.type === "component" ? block.error : undefined,
          undefined,
          `${name} example ${i}: block has an error`,
        );
      }
      const blocks = parsed.blocks.filter((b) => b.type === "component") as ComponentBlock[];
      assert.equal(blocks.length, 1, `${name} example ${i} did not parse as one component`);
      assert.equal(blocks[0]!.name, name);
      produced += blocks[0]!.name === name ? 1 : 0;
    }
    assert.ok(produced >= 1, `${name} has no example that produces a ${name} block`);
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
  assert.equal(tone.depth, 0);
  assert.equal(tone.required, false);
  assert.equal(tone.default, "info");
  assert.deepEqual(tone.enum, ["info", "tip", "warning", "danger", "note"]);
  assert.ok(tone.description);

  const chart = propsTable(COMPONENT_SCHEMAS.chart);
  assert.deepEqual(chart.find((r) => r.name === "type")?.enum, ["bar", "line", "area", "pie"]);
  assert.equal(chart.find((r) => r.name === "x")?.required, true);
  const data = chart.find((r) => r.name === "series[].data");
  assert.ok(data && data.depth === 1, "series[].data missing from the props table");
  assert.equal(data.type, "number[]");
  assert.ok(data.description);

  const decision = propsTable(COMPONENT_SCHEMAS.decision);
  assert.equal(decision.find((r) => r.name === "question")?.required, true);
  assert.equal(decision.find((r) => r.name === "rationale")?.required, false);
  assert.ok(decision.find((r) => r.name === "options[].label")?.required);
  assert.equal(decision.find((r) => r.name === "options[].id")?.required, false);

  const timeline = propsTable(COMPONENT_SCHEMAS.timeline);
  const items = timeline.find((r) => r.name === "items");
  assert.ok(items);
  assert.match(items.type, /status\?:done\|current\|upcoming/, "nested enum missing from the inline type");
  const status = timeline.find((r) => r.name === "items[].status");
  assert.ok(status && status.depth === 1);
  assert.deepEqual(status.enum, ["done", "current", "upcoming"]);
  assert.ok(status.description);

  // literal values keep their type (numbers, not strings) so YAML variants stay unquoted
  const columns = propsTable(COMPONENT_SCHEMAS.cards).find((r) => r.name === "columns");
  assert.deepEqual(columns?.enum, [2, 3]);
});

test("every documented prop of every component has a description", () => {
  for (const name of COMPONENT_NAMES) {
    for (const row of documentedRows(name)) {
      assert.ok(row.description, `${name}.${row.name} has no description`);
    }
  }
});

test("every enum variant of every component parses, validates and sets the prop", () => {
  for (const name of COMPONENT_NAMES) {
    const meta = COMPONENT_META[name];
    for (const row of documentedRows(name)) {
      if (!row.enum || row.enum.length < 2) continue;
      for (const value of row.enum) {
        const md = variantExample(meta.examples[0]!, row.name, value);
        if (row.depth > 0 || meta.body === "nested") {
          // nested fields and columns bodies are not swapped; examples cover them
          assert.equal(md, null, `${name}.${row.name}=${String(value)} should not produce a variant`);
          continue;
        }
        assert.ok(md, `${name}.${row.name}=${String(value)} produced no variant`);
        const block = firstComponent(md); // throws on any validation error
        assert.equal(block.name, name);
        assert.equal(
          String(block.props?.[row.name]),
          String(value),
          `${name}.${row.name}=${String(value)} not applied`,
        );
      }
    }
  }
});

test("every enum value of every documented field appears in the guide (nested ones in the summary too)", () => {
  for (const name of COMPONENT_NAMES) {
    for (const row of documentedRows(name)) {
      for (const value of row.enum ?? []) {
        const text = String(value);
        assert.ok(COMPONENT_GUIDE.includes(text), `${name}.${row.name}: "${text}" missing from the guide`);
        if (row.depth > 0) {
          assert.ok(COMPONENT_GUIDE_SUMMARY.includes(text), `${name}.${row.name}: "${text}" missing from the summary`);
        }
      }
    }
  }
});

test("editor templates come from the metadata and every example-like template validates", () => {
  for (const name of COMPONENT_NAMES) {
    const template = COMPONENT_META[name].template;
    assert.ok(template, `${name} has no editor template`);
    assert.ok(template.snippet.length > 0, `${name} has an empty template snippet`);
    assert.ok(template.snippet.includes(template.select), `${name} template select is not in the snippet`);
    const block = firstComponent(template.snippet);
    assert.equal(block.name, name, `${name} template did not parse as ${name}`);
  }
});

test("the generated guide covers every component, its props and its examples", () => {
  for (const name of COMPONENT_NAMES) {
    const meta = COMPONENT_META[name];
    assert.ok(COMPONENT_GUIDE.includes(`### ${name} — ${meta.summary}`), `${name} missing from guide`);
    assert.ok(COMPONENT_GUIDE_SUMMARY.includes(`- ${name} (`), `${name} missing from summary`);
    for (const example of meta.examples) {
      assert.ok(COMPONENT_GUIDE.includes(example), `${name} example missing from guide`);
    }
    for (const row of documentedRows(name)) {
      assert.ok(COMPONENT_GUIDE.includes(`\`${row.name}\``), `${name}.${row.name} missing from guide`);
    }
  }
});

test("every stats tone alias is accepted and listed in the guide and the summary", () => {
  for (const [alias, tone] of Object.entries(STAT_TONE_ALIASES)) {
    const parsed = COMPONENT_SCHEMAS.stats.safeParse({ items: [{ label: "x", value: 1, tone: alias }] });
    assert.ok(parsed.success, `stats tone alias "${alias}" rejected`);
    assert.equal((parsed.data as { items: { tone: string }[] }).items[0]!.tone, tone);
    assert.ok(COMPONENT_GUIDE.includes(`\`${alias}\``), `alias "${alias}" missing from the guide`);
    assert.ok(COMPONENT_GUIDE_SUMMARY.includes(`\`${alias}\``), `alias "${alias}" missing from the summary`);
  }
});

test("every component hint reaches the server instructions", () => {
  for (const name of COMPONENT_NAMES) {
    const hint = COMPONENT_META[name].hint;
    if (hint) assert.ok(COMPONENT_GUIDE_SUMMARY.includes(hint), `${name} hint missing from the summary`);
  }
  assert.match(COMPONENT_GUIDE_SUMMARY, /- decision .*`chosen` must match an option `id`/);
});

/** Every Markdown file under `templates/` at the repo root (onboarding notes), recursively. */
function templateFiles(dir = join(import.meta.dirname, "..", "..", "..", "templates")): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return templateFiles(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

test("every note template parses with a title and no component errors, and its links hit other templates", () => {
  const files = templateFiles();
  assert.ok(files.length >= 5, "onboarding templates missing");
  const notes = files.map((file) => ({ file, parsed: parseNote(readFileSync(file, "utf8")) }));
  const byTitle = new Map(notes.map((n) => [n.parsed.title?.toLowerCase(), n.parsed]));
  for (const { file, parsed } of notes) {
    assert.deepEqual(parsed.errors, [], `${file} failed validation`);
    assert.ok(parsed.title, `${file} has no H1 title`);
    for (const block of walk(parsed.blocks)) {
      if (block.type === "component") assert.equal(block.error, undefined, `${file}: ${block.name} has an error`);
    }
    for (const link of parsed.links) {
      const target = byTitle.get(link.path.at(-1)?.toLowerCase());
      assert.ok(target, `${file}: [[${link.raw}]] matches no template title`);
      if (link.anchor) {
        const ids = walk(target.blocks).map((b) => (b.type === "component" || b.type === "heading" ? b.id : null));
        assert.ok(ids.includes(link.anchor), `${file}: [[${link.raw}]] anchor is not a block id`);
      }
    }
  }
});
