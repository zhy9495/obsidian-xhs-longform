import { describe, expect, it } from "vitest";
import { inlineLength, splitFlowBlock, splitInlines } from "../src/inline-utils";
import type { Inline, ListBlock } from "../src/types";

describe("inline AST splitting", () => {
  const value: Inline[] = [
    { type: "text", text: "前" },
    { type: "bold", children: [{ type: "text", text: "粗体" }, { type: "highlight", children: [{ type: "text", text: "高亮" }] }] },
    { type: "text", text: "后" }
  ];

  it("counts visible characters recursively", () => expect(inlineLength(value)).toBe(6));

  it("splits inside nested marks without losing their structure", () => {
    const [before, after] = splitInlines(value, 4);
    expect(before).toEqual([{ type: "text", text: "前" }, { type: "bold", children: [{ type: "text", text: "粗体" }, { type: "highlight", children: [{ type: "text", text: "高" }] }] }]);
    expect(after).toEqual([{ type: "bold", children: [{ type: "highlight", children: [{ type: "text", text: "亮" }] }] }, { type: "text", text: "后" }]);
  });

  it.each([false, true])("distinguishes continuation lines from new items (ordered=%s)", ordered => {
    const list: ListBlock = { type: "list", ordered, items: ["abc", "defgh", "ijk"].map(text => [{ type: "text", text }]) };
    const [, next] = splitFlowBlock(list, 4);
    expect(next).toMatchObject({ firstItemContinued: true, start: 2 });
    if (next?.type !== "list") throw new Error("missing list continuation");
    const [, again] = splitFlowBlock(next, 2);
    expect(again).toMatchObject({ firstItemContinued: true, start: 2 });
    const [, boundary] = splitFlowBlock(next, 4);
    expect(boundary).toMatchObject({ firstItemContinued: false, start: 3 });
    const [, exact] = splitFlowBlock(list, 3);
    expect(exact).toMatchObject({ firstItemContinued: false, start: 2 });
  });

  it("splits lists within an item and keeps list semantics on both pages", () => {
    const list: ListBlock = { type: "list", ordered: false, items: [[{ type: "text", text: "abc" }], [{ type: "bold", children: [{ type: "text", text: "def" }] }]] };
    const [before, after] = splitFlowBlock(list, 4);
    expect(before).toMatchObject({ type: "list", items: [[{ type: "text", text: "abc" }], [{ type: "bold", children: [{ type: "text", text: "d" }] }]] });
    expect(after).toMatchObject({ type: "list", items: [[{ type: "bold", children: [{ type: "text", text: "ef" }] }]] });
  });
});
