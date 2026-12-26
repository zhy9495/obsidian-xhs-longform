import type { LayoutMeasurer } from "./measure";
import type { Block, ListBlock, Page, TextBlock } from "./types";

type Body = ListBlock | (TextBlock & { type: "paragraph" });
const isBody = (b: Block | undefined): b is Body => b?.type === "paragraph" || b?.type === "list";

// Reassemble the old page break before measuring new ones. List fragments
// may meet either between items or in the middle of a single item.
function rejoin(left: Body, right: Body): Body | null {
  if (!left.continuesNext || !right.continuedFromPrevious) return null;
  if (left.type === "paragraph" && right.type === "paragraph") {
    return { ...left, inlines: [...left.inlines, ...right.inlines], continuesNext: right.continuesNext };
  }
  if (left.type !== "list" || right.type !== "list") return null;
  const items = [...left.items];
  if (right.firstItemContinued) items.push([...items.pop()!, ...right.items[0]!]);
  items.push(...right.items.slice(right.firstItemContinued ? 1 : 0));
  return { ...left, items, continuesNext: right.continuesNext };
}

export function mergeShortTail(pages: Page[], m: LayoutMeasurer, skippedGap = false): void {
  if (pages.length < 2) return;
  const previous = pages.at(-2)!;
  const last = pages.at(-1)!;
  const left = previous.blocks.at(-1);
  const right = last.blocks[0];
  if (!isBody(right) || !last.blocks.every(b => isBody(b) || b.type === "spacer")) return;
  if (!isBody(left) && left?.type !== "spacer") return;
  if (last.blocks.reduce((n, b) => n + (isBody(b) ? m.lineCount(b) : 0), 0) > 2) return;

  const capacity = pages.length === 2 ? m.firstPageContentHeight : m.contentHeight;
  const height = (blocks: Block[]) => blocks.reduce((n, b, i) => n + m.measure(b, i === blocks.length - 1), 0);
  const joined = !skippedGap && isBody(left) && rejoin(left, right);
  // A full paragraph may have fitted only by omitting its bottom margin.
  // Restore that margin and any skipped blank line if it becomes interior.
  const all = previous.blocks.slice(0, -1);
  if (joined) all.push(joined, ...last.blocks.slice(1));
  else {
    all.push(isBody(left) && left.continuesNext ? { ...left, continuesNext: false } : left);
    if (skippedGap) all.push({ type: "spacer" });
    all.push(...last.blocks);
  }
  // Keep natural page breaks unless all remaining content fits as-is.
  // A sparse penultimate page suggests the article has already ended.
  if (height(all) > capacity) return;
  previous.blocks = all;
  pages.pop();
}
