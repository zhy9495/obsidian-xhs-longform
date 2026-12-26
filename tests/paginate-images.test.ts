import { describe, expect, it } from "vitest";
import type { LayoutMeasurer } from "../src/measure";
import { paginate } from "../src/paginate";
import { parseMarkdown } from "../src/parser";
import type { Block, ImageBlock } from "../src/types";

const image: ImageBlock = { type: "image", link: "demo.png", alt: "", aspectRatio: 1080 / 449 };
const title: Block = { type: "cover-title", inlines: [] };
const lead: Block = { type: "paragraph", inlines: [] };
const spacer: Block = { type: "spacer" };
const layout = (firstPageContentHeight = 1208) => ({
  contentWidth: 904,
  contentHeight: 1208,
  firstPageContentHeight,
  measure(block: Block) {
    if (block.type === "image") return block.displaySize!.height + (block.compactTop ? 0 : 20) + (block.endsPage ? 0 : 20);
    return block.type === "spacer" ? 28 : 100;
  }
} as LayoutMeasurer);

describe("body images", () => {
  it("reads Obsidian width hints without treating numeric Markdown alt text as width", () => {
    expect(parseMarkdown("![[demo.png|540]]")[0]).toMatchObject({ requestedWidth: 540 });
    expect(parseMarkdown("![图|540](demo.png)")[0]).toMatchObject({ requestedWidth: 540, alt: "图" });
    expect(parseMarkdown("![2026](demo.png)")[0]).not.toHaveProperty("requestedWidth");
    expect(parseMarkdown("![[demo.png|0]]")[0]).not.toHaveProperty("requestedWidth");
  });

  it("uses the smaller of the width hint and the column width", () => {
    for (const requestedWidth of [540, 1200]) {
      const width = Math.min(904, requestedWidth);
      const pages = paginate([{ ...image, requestedWidth, aspectRatio: 1080 / 353 }], layout());
      expect(pages[0]!.blocks[0]).toMatchObject({ displaySize: { width, height: width / (1080 / 353) } });
    }
  });

  it("uses the remaining space without modifying the original image", () => {
    const pages = paginate([title, lead, spacer, image], layout(588));
    expect(pages).toHaveLength(1);
    expect(pages[0]!.blocks[3]).toMatchObject({ displaySize: { width: 320 * (1080 / 449), height: 320 } });
    expect(image.displaySize).toBeUndefined();
  });

  it("moves the introduction too when fitting would shrink the image too far", () => {
    const pages = paginate([title, lead, spacer, image], layout(480));
    expect(pages.map(page => page.blocks.map(block => block.type))).toEqual([
      ["cover-title"], ["paragraph", "spacer", "image"]
    ]);
  });

  it.each([156, 192, 228])("removes redundant gaps before moving a wide screenshot (author %i px)", authorHeight => {
    const wide = { ...image, aspectRatio: 1080 / 353 };
    const author: Block = { type: "author", nickname: "demo", subtitle: "", avatarDataUrl: "", showText: true };
    const intro: Block = { type: "paragraph", inlines: [] };
    const m = layout();
    const measure = m.measure.bind(m);
    m.measure = b => b === author ? authorHeight : b === title ? 252.8 : b === intro ? 314.4 : b === lead ? 167.2 : measure(b);
    const pages = paginate([author, title, intro, spacer, lead, spacer, wide], m);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.blocks).toEqual([author, title, intro, lead, expect.objectContaining({ compactTop: true })]);
    expect(pages[0]!.blocks.reduce((sum, b) => sum + m.measure(b), 0)).toBeLessThanOrEqual(1208);
    expect(wide).not.toHaveProperty("compactTop");
  });

  it.each([108, 132, 156])("recovers author spacing when an extra wrapped line pushes the image (%i px)", avatar => {
    const wide = { ...image, aspectRatio: 1080 / 353 };
    const author: Block = { type: "author", nickname: "demo", subtitle: "", avatarDataUrl: "", showText: true };
    const intro: Block = { type: "paragraph", inlines: [] };
    const m = layout();
    const measure = m.measure.bind(m);
    const gap = avatar === 108 ? 48 : avatar === 132 ? 60 : 72;
    m.measure = b => b.type === "author" ? avatar + (b.compactBottom ? 20 : gap)
      : b === title ? 252.8 : b === intro ? 388 : b === lead ? 167.2 : measure(b);
    const blocks = [author, title, intro, spacer, lead, spacer, wide, spacer, lead];
    const pages = paginate(blocks, m);
    expect(pages[0]!.blocks.at(-1)).toMatchObject({ type: "image", displaySize: { height: 380 - avatar } });
    expect(pages[0]!.blocks.reduce((sum, b) => sum + m.measure(b), 0)).toBeLessThanOrEqual(m.contentHeight);
    expect(pages[1]!.blocks).toEqual([lead]);
    expect(author).not.toHaveProperty("compactBottom");
    expect(wide).not.toHaveProperty("endsPage");
    m.firstPageContentHeight -= 100;
    const shorter = paginate(blocks, m);
    expect(shorter[0]!.blocks[0]).toBe(author);
    expect(shorter[1]!.blocks.slice(0, 2)).toEqual([lead, spacer]);
  });

  it.each([[501, 2], [502, 1], [503, 1]])("respects the readability boundary at %i px", (capacity, count) => {
    const pages = paginate([title, lead, spacer, image], layout(capacity));
    expect(pages).toHaveLength(count);
    expect(pages.at(-1)!.blocks).toContain(lead);
  });

  it("fits a tall image within the first page including both margins", () => {
    const pages = paginate([{ ...image, aspectRatio: 0.25 }], layout(800));
    expect(pages[0]!.blocks[0]).toMatchObject({ displaySize: { width: 190, height: 760 } });
  });
});
