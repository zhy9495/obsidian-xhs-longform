import { mergeShortTail } from "./merge-short-tail";
import { GEOMETRY as G } from "./presets";
import type { Block, ImageBlock, ListBlock, Page, TableBlock, TextBlock } from "./types";
import { LayoutMeasurer } from "./measure";

const isFlow = (block: Block): block is TextBlock | ListBlock =>
  block.type === "paragraph" || block.type === "quote" || block.type === "code-block" || block.type === "cover-title" || block.type === "list";

// Keep at least 75% of the width the image would get on a fresh page.
function fitImage(image: ImageBlock, measurer: LayoutMeasurer, available: number, empty: boolean): ImageBlock | null {
  const ratio = image.aspectRatio;
  if (!ratio) return image;
  const margins = (image.compactTop ? 0 : G.mediaMargin) + (image.endsPage ? 0 : G.mediaMargin);
  const width = Math.min(measurer.contentWidth, image.requestedWidth ?? Infinity);
  const fullHeight = Math.min(width / ratio, measurer.contentHeight - margins);
  const height = Math.min(fullHeight, Math.floor(available - margins));
  if (height <= 0 || (!empty && height < fullHeight * 0.75)) return null;
  return { ...image, displaySize: { width: Math.min(width, height * ratio), height } };
}

// On a tight first page the author row has a larger gap than ordinary
// paragraphs. Spend that extra space only if the whole group will then fit.
function fitBelowAuthor(current: Block[], image: ImageBlock, measurer: LayoutMeasurer, available: number) {
  const author = current[0];
  if (author?.type !== "author" || !author.showText || !image.aspectRatio ||
      current.some(b => b.type === "image" || b.type === "image-pair" || b.type === "motion")) return null;
  const compact = { ...author, compactBottom: true };
  const saved = measurer.measure(author) - measurer.measure(compact);
  // The last image needs no trailing gap. The footer has its own safe area.
  const fitted = fitImage({ ...image, endsPage: true }, measurer, available + saved, false);
  return fitted ? { author: compact, image: fitted, fillsPage: available + saved - measurer.measure(fitted) < 1 } : null;
}

export function paginate(blocks: Block[], measurer: LayoutMeasurer): Page[] {
  const queue = [...blocks];
  const pages: Page[] = [];
  let current: Block[] = [];
  let used = 0;
  let skippedLeadingGap = false;

  const flush = () => {
    if (current.length) {
      pages.push({ blocks: current });
      skippedLeadingGap = false;
    }
    current = []; used = 0;
  };

  while (queue.length) {
    let block = queue.shift()!;
    if (block.type === "spacer" && current.length === 0) {
      skippedLeadingGap = true;
      continue;
    }
    if (block.type === "motion" && current.some((item) => item.type === "motion")) {
      flush();
    }

    const pageCapacity = pages.length === 0 ? measurer.firstPageContentHeight : measurer.contentHeight;
    const remaining = pageCapacity - used;
    if (block.type === "image") {
      const fitted = fitImage(block, measurer, remaining, !current.length);
      if (!fitted) { flush(); queue.unshift(block); continue; }
      block = fitted;
    }
    const height = measurer.measure(block);

    // Keep a short introduction with its image if both can fit on a new page.
    const shortIntro = block.type === "paragraph" && height <= measurer.contentHeight / 4;
    if (current.length && (block.type === "subtitle" || shortIntro)) {
      let gap = 0;
      let index = 0;
      while (queue[index]?.type === "spacer") gap += measurer.measure(queue[index++]!);
      const next = queue[index];
      if (next?.type === "image") {
        const needed = height + gap;
        if (!fitImage(next, measurer, remaining - needed, false)) {
          // Markdown blank lines add spacers on top of the paragraph margins.
          // Try the native gaps alone before moving the whole group to a new page.
          const prior = current.at(-1);
          const trimBefore = prior?.type === "spacer" && current.at(-2)?.type === "paragraph";
          const recovered = trimBefore ? measurer.measure(prior) : 0;
          const compact = { ...next, compactTop: true };
          const available = remaining + recovered - height;
          const regular = shortIntro && fitImage(compact, measurer, available, false);
          const tight = shortIntro && fitBelowAuthor(current, compact, measurer, available);
          // Use all the remaining space for a constrained image, even if a
          // smaller avatar would just barely allow the original gaps.
          if (tight && (!regular || tight.fillsPage)) {
            current[0] = tight.author;
            if (trimBefore) current.pop();
            current.push(block, tight.image);
            queue.splice(0, index + 1);
            flush(); continue;
          }
          if (regular) {
            if (trimBefore) { current.pop(); used -= recovered; }
            queue.splice(0, index + 1, compact);
          } else if (fitImage(next, measurer, measurer.contentHeight - needed, false)) {
            flush(); queue.unshift(block); continue;
          }
        }
      } else if (next && (block.type === "subtitle" || next.type === "image-pair")) {
        const needed = height + gap + measurer.minimumHeight(next);
        if (needed > remaining && needed <= measurer.contentHeight) {
          flush(); queue.unshift(block); continue;
        }
      }
    }

    if (height <= pageCapacity - used + 0.01) { current.push(block); used += height; continue; }

    if (block.type === "table" && height > pageCapacity) {
      const [before, after] = splitTable(block, remaining, pageCapacity, measurer);
      if (before) { current.push(before); used += measurer.measure(before); }
      if (after) queue.unshift(after);
      flush();
      continue;
    }

    if (isFlow(block)) {
      const [before, after] = measurer.splitToHeight(block, remaining);
      if (before) { current.push(before); used += measurer.measure(before); }
      if (after) queue.unshift(after);
      if (!before && current.length === 0) {
        // A pathological single line taller than the canvas must still make progress.
        current.push(block);
      }
      flush();
      continue;
    }

    if (current.length) { flush(); queue.unshift(block); continue; }
    current.push(block); flush();
  }
  const gapAtLastBreak = skippedLeadingGap;
  flush();
  mergeShortTail(pages, measurer, gapAtLastBreak);
  return pages.length ? pages : [{ blocks: [] }];
}

function splitTable(table: TableBlock, available: number, pageCapacity: number, measurer: LayoutMeasurer): [TableBlock | null, TableBlock | null] {
  let accepted = 0;
  for (let count = 1; count <= table.rows.length; count++) {
    const candidate: TableBlock = { ...table, rows: table.rows.slice(0, count) };
    if (measurer.measure(candidate) <= available + 0.01) accepted = count;
    else break;
  }
  if (accepted === 0) {
    // An individual row can theoretically exceed a full page. Row-level splitting
    // is the promised granularity, so keep the row intact and guarantee progress.
    if (available >= pageCapacity - 0.01 && table.rows.length) {
      return [{ ...table, rows: table.rows.slice(0, 1) }, table.rows.length > 1 ? { ...table, rows: table.rows.slice(1) } : null];
    }
    return [null, table];
  }
  const before: TableBlock = { ...table, rows: table.rows.slice(0, accepted) };
  const remaining = table.rows.slice(accepted);
  return [before, remaining.length ? { ...table, rows: remaining } : null];
}
