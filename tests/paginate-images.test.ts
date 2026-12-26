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
    if (block.type === "image") return block.displaySize!.height + 40;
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

  it("fits a tall image within the first page including both margins", () => {
    const pages = paginate([{ ...image, aspectRatio: 0.25 }], layout(800));
    expect(pages[0]!.blocks[0]).toMatchObject({ displaySize: { width: 190, height: 760 } });
  });
});
