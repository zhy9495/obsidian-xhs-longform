import type { LayoutMeasurer } from "./measure";
import type { Block, ListBlock, Page, TextBlock } from "./types";
import { inlineLength, splitFlowBlock } from "./inline-utils";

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

export function balanceTail(pages: Page[], m: LayoutMeasurer, skippedGap = false): void {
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
  const joined = isBody(left) && rejoin(left, right);
  // A full paragraph may have fitted only by omitting its bottom margin.
  // Restore that margin and any skipped blank line if it becomes interior.
  const all = previous.blocks.slice(0, -1);
  if (joined) all.push(joined, ...last.blocks.slice(1));
  else {
    all.push(isBody(left) && left.continuesNext ? { ...left, continuesNext: false } : left);
    if (skippedGap) all.push({ type: "spacer" });
    all.push(...last.blocks);
  }
  if (height(all) <= capacity + 0.01) {
    previous.blocks = all;
    pages.pop();
    return;
  }

  // Only move trailing prose. Never detach a heading or media from its context.
  const originalTail = height(last.blocks);
  let best = Math.abs(height(previous.blocks) / capacity - originalTail / m.contentHeight);
  const consider = (a: Block[], b: Block[]) => {
    if (!a.length || !b.length || !isBody(a.at(-1))) return;
    const h1 = height(a), h2 = height(b);
    if (h1 > capacity + 0.01 || h2 > m.contentHeight + 0.01) return;
    const gap = Math.abs(h1 / capacity - h2 / m.contentHeight);
    if (gap >= best || h2 <= originalTail || Math.min(h1 / capacity, h2 / m.contentHeight) < 1 / 3) return;
    best = gap;
    previous.blocks = a;
    last.blocks = b;
  };

  for (let i = all.length - 1; i >= 0; i--) {
    const block = all[i]!;
    if (block.type === "spacer") continue;
    if (!isBody(block)) break;
    const before = all.slice(0, i);
    const after = all.slice(i + 1);
    consider(before.at(-1)?.type === "spacer" ? before.slice(0, -1) : before, all.slice(i));
    if (block.type === "list") {
      let offset = 0;
      for (const item of block.items.slice(0, -1)) {
        offset += inlineLength(item);
        const [head, tail] = splitFlowBlock(block, offset);
        if (head && tail) consider([...before, head], [tail, ...after]);
      }
    }
  }
  // If no reasonable paragraph/item boundary exists, rebalance a long flow
  // at a measured line break without changing the font or the line height.
  if (best <= 1 / 3) return;
  const target = height(all) * capacity / (capacity + m.contentHeight);
  let used = 0;
  for (const [i, block] of all.entries()) {
    const h = m.measure(block);
    if (isBody(block) && used < target && used + h > target &&
        all.slice(i).every(b => isBody(b) || b.type === "spacer")) {
      const [head, tail] = m.splitToHeight(block, target - used);
      if (head && tail) consider([...all.slice(0, i), head], [tail, ...all.slice(i + 1)]);
    }
    used += h;
  }
}
