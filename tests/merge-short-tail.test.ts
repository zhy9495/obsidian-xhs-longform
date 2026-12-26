import { describe, expect, it } from "vitest";
import { paginate } from "../src/paginate";
import { mergeShortTail } from "../src/merge-short-tail";
import { inlineLength, splitFlowBlock } from "../src/inline-utils";
import type { LayoutMeasurer } from "../src/measure";
import type { Block, ListBlock, Page, TextBlock } from "../src/types";

const paragraph = (n: number): TextBlock => ({ type: "paragraph", inlines: [{ type: "text", text: "x".repeat(n) }] });
const spacer: Block = { type: "spacer" };
const lines = (b: Block) => b.type === "list" ? b.items.reduce((s, item) => s + inlineLength(item), 0)
  : b.type === "paragraph" ? inlineLength(b.inlines) : 0;
const layout = (capacity = 100) => ({
  firstPageContentHeight: capacity,
  contentHeight: capacity,
  lineCount: lines,
  measure: (b: Block, end = false) => b.type === "spacer" ? 4 : lines(b) * 10 + (end ? 0 : 5),
  splitToHeight: (b: TextBlock | ListBlock, height: number) => splitFlowBlock(b, Math.floor(height / 10))
} as unknown as LayoutMeasurer);
const counts = (pages: Page[]) => pages.map(p => p.blocks.reduce((s, b) => s + lines(b), 0));

describe("last page typography", () => {
  it.each([[1, 8], [2, 7]])("merges %i lines when the last margin alone would overflow", (tail, head) => {
    const pages = [{ blocks: [paragraph(head)] }, { blocks: [paragraph(tail)] }];
    mergeShortTail(pages, layout(95));
    expect(counts(pages)).toEqual([9]);
  });

  it("keeps a page break when a merge would overflow by one pixel", () => {
    const pages = [{ blocks: [paragraph(4), paragraph(3)] }, { blocks: [paragraph(2)] }];
    mergeShortTail(pages, layout(99));
    expect(counts(pages)).toEqual([7, 2]);
  });

  it("keeps the penultimate page full instead of moving a five-line paragraph", () => {
    const pages = [{ blocks: [paragraph(6), spacer, paragraph(4), spacer, { ...paragraph(5), continuesNext: true }] },
      { blocks: [paragraph(2)] }];
    const original = structuredClone(pages);
    mergeShortTail(pages, layout(170), true);
    expect(counts(pages)).toEqual([15, 2]);
    expect(pages).toEqual(original);
  });

  it("keeps a natural split inside a long paragraph", () => {
    const [a, b] = splitFlowBlock(paragraph(12), 10);
    const pages = [{ blocks: [a!] }, { blocks: [b!] }];
    mergeShortTail(pages, layout());
    expect(counts(pages)).toEqual([10, 2]);
  });

  it.each([true, false])("keeps a split list item and its numbering (ordered=%s)", ordered => {
    const list: ListBlock = { type: "list", ordered, items: [3, 3, 3, 3].map(n => paragraph(n).inlines) };
    const [a, b] = splitFlowBlock(list, 10);
    const pages = [{ blocks: [a!] }, { blocks: [b!] }];
    mergeShortTail(pages, layout());
    expect(counts(pages)).toEqual([10, 2]);
    expect(pages[1]!.blocks[0]).toMatchObject({ firstItemContinued: true, start: 4 });
  });

  it.each([[98, 2], [99, 1]])("counts the original gap and paragraph margin at %i px", (capacity, count) => {
    const pages: Page[] = [{ blocks: [{ ...paragraph(7), continuesNext: true }] }, { blocks: [paragraph(2)] }];
    mergeShortTail(pages, layout(capacity), true);
    expect(pages).toHaveLength(count);
    if (count === 1) expect(pages[0]!.blocks).toEqual([{ ...paragraph(7), continuesNext: false }, spacer, paragraph(2)]);
  });

  it("rejoins a split list only when it fits and preserves every item", () => {
    const list: ListBlock = { type: "list", ordered: true, items: ["abc", "def", "ghi"].map(text => [{ type: "text", text }]) };
    const [a, b] = splitFlowBlock(list, 7);
    const pages = [{ blocks: [a!] }, { blocks: [b!] }];
    mergeShortTail(pages, layout(90));
    expect(pages).toHaveLength(1);
    const merged = pages[0]!.blocks[0];
    if (merged?.type !== "list") throw new Error("missing list");
    expect(merged.items.map(item => item.map(i => i.type === "text" ? i.text : "").join("")))
      .toEqual(["abc", "def", "ghi"]);
  });

  it.each([1, 2])("preserves a natural %i-line ending through pagination", tail => {
    const blocks = [paragraph(6), spacer, paragraph(4), spacer, paragraph(5), spacer, paragraph(tail)];
    const pages = paginate(blocks, layout(168));
    expect(counts(pages)).toEqual([15, tail]);
    expect(pages[0]!.blocks.filter(b => b.type === "spacer")).toHaveLength(2);
    expect(pages[1]!.blocks).toEqual([paragraph(tail)]);
  });

  it("leaves normal endings and images with their captions alone", () => {
    const image: Block = { type: "image", link: "demo.png", alt: "" };
    for (const end of [[paragraph(3)], [image], [paragraph(1), image]]) {
      const pages = [{ blocks: [paragraph(5), paragraph(4)] }, { blocks: end }];
      const original = structuredClone(pages);
      mergeShortTail(pages, layout());
      expect(pages).toEqual(original);
    }
  });
});
