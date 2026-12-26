import { describe, expect, it } from "vitest";
import { balanceTail } from "../src/balance-tail";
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
    balanceTail(pages, layout(95));
    expect(counts(pages)).toEqual([9]);
  });

  it("keeps a page break when a merge would overflow by one pixel", () => {
    const pages = [{ blocks: [paragraph(4), paragraph(3)] }, { blocks: [paragraph(2)] }];
    balanceTail(pages, layout(99));
    expect(counts(pages)).toEqual([4, 5]);
  });

  it("moves whole paragraphs and restores the interior blank line", () => {
    const pages = [{ blocks: [paragraph(6), spacer, paragraph(4), spacer, { ...paragraph(5), continuesNext: true }] },
      { blocks: [paragraph(2)] }];
    balanceTail(pages, layout(170), true);
    expect(counts(pages)).toEqual([10, 7]);
    expect(pages[1]!.blocks).toEqual([{ ...paragraph(5), continuesNext: false }, spacer, paragraph(2)]);
  });

  it("splits a long paragraph at a measured line when no whole block can move", () => {
    const [a, b] = splitFlowBlock(paragraph(12), 10);
    const pages = [{ blocks: [a!] }, { blocks: [b!] }];
    balanceTail(pages, layout());
    expect(counts(pages)).toEqual([6, 6]);
  });

  it.each([true, false])("uses list boundaries and preserves numbering (ordered=%s)", ordered => {
    const list: ListBlock = { type: "list", ordered, items: [3, 3, 3, 3].map(n => paragraph(n).inlines) };
    const [a, b] = splitFlowBlock(list, 10);
    const pages = [{ blocks: [a!] }, { blocks: [b!] }];
    balanceTail(pages, layout());
    expect(counts(pages)).toEqual([6, 6]);
    expect(pages[1]!.blocks[0]).toMatchObject({ firstItemContinued: false, start: 3 });
  });

  it("leaves normal endings and images with their captions alone", () => {
    const image: Block = { type: "image", link: "demo.png", alt: "" };
    for (const end of [[paragraph(3)], [image], [paragraph(1), image]]) {
      const pages = [{ blocks: [paragraph(5), paragraph(4)] }, { blocks: end }];
      const original = structuredClone(pages);
      balanceTail(pages, layout());
      expect(pages).toEqual(original);
    }
  });
});
