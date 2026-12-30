import { toPng } from 'html-to-image';

export interface ExportElementPngOptions {
  filename: string;
  backgroundColor?: string;
  pixelRatio?: number;
  /** Optional explicit width/height override; defaults to full scroll bounds so wide tables aren't clipped. */
  expandScrollableTables?: boolean;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.png$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  return `${cleaned || 'al-furqaan-export'}.png`;
}

function resolveBackgroundColor(el: HTMLElement, explicit?: string): string {
  if (explicit) return explicit;
  const computed = window.getComputedStyle(el).backgroundColor;
  if (
    computed &&
    computed !== 'transparent' &&
    computed !== 'rgba(0, 0, 0, 0)'
  ) {
    return computed;
  }
  const isDark = document.documentElement.classList.contains('dark');
  return isDark ? '#0F172A' : '#FFFFFF';
}

function shouldIncludeNode(node: Node): boolean {
  if (!(node instanceof Element)) return true;
  if (node.getAttribute('data-png-exclude') === 'true') return false;
  if (node.classList.contains('png-export-ignore')) return false;
  return true;
}

/**
 * Exports any chart card, graph, gauge, or scrollable table container as a crisp
 * high-DPI PNG image using native browser SVG foreignObject rendering (supports
 * Tailwind v4 oklch() colors, CSS custom properties, Recharts SVGs, and web fonts).
 */
export async function exportElementToPng(
  element: HTMLElement,
  options: ExportElementPngOptions
): Promise<void> {
  const {
    filename,
    backgroundColor,
    pixelRatio = 2,
    expandScrollableTables = true,
  } = options;

  const resolvedBg = resolveBackgroundColor(element, backgroundColor);

  // Temporarily widen overflow-x-auto containers if exporting a table wider than the viewport
  const restoredStyles: Array<{
    node: HTMLElement;
    overflow: string;
    maxWidth: string;
    width: string;
    minWidth: string;
  }> = [];

  let captureWidth = Math.ceil(element.getBoundingClientRect().width);
  let captureHeight = Math.ceil(element.getBoundingClientRect().height);

  try {
    if (expandScrollableTables) {
      const scrollContainers = Array.from(
        element.querySelectorAll<HTMLElement>('.overflow-x-auto, .reports-table-wrap')
      );
      let maxNeededWidth = captureWidth;
      for (const sc of scrollContainers) {
        if (sc.scrollWidth > sc.clientWidth + 4) {
          const delta = sc.scrollWidth - sc.clientWidth;
          maxNeededWidth = Math.max(maxNeededWidth, captureWidth + delta);
        }
      }
      if (maxNeededWidth > captureWidth) {
        restoredStyles.push({
          node: element,
          overflow: element.style.overflow,
          maxWidth: element.style.maxWidth,
          width: element.style.width,
          minWidth: element.style.minWidth,
        });
        element.style.width = `${maxNeededWidth}px`;
        element.style.maxWidth = 'none';
        element.style.overflow = 'visible';

        for (const sc of scrollContainers) {
          if (sc.scrollWidth > sc.clientWidth + 4) {
            restoredStyles.push({
              node: sc,
              overflow: sc.style.overflow,
              maxWidth: sc.style.maxWidth,
              width: sc.style.width,
              minWidth: sc.style.minWidth,
            });
            sc.style.overflow = 'visible';
            sc.style.maxWidth = 'none';
            sc.style.width = `${sc.scrollWidth}px`;
          }
        }
        // Let layout settle for one frame before capturing
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        const rect = element.getBoundingClientRect();
        captureWidth = Math.max(maxNeededWidth, Math.ceil(rect.width));
        captureHeight = Math.ceil(rect.height);
      }
    }

    const baseOptions = {
      pixelRatio,
      backgroundColor: resolvedBg,
      width: Math.max(1, captureWidth),
      height: Math.max(1, captureHeight),
      filter: shouldIncludeNode,
      cacheBust: false,
      style: {
        margin: '0',
      },
    };

    let dataUrl: string;
    try {
      dataUrl = await toPng(element, baseOptions);
    } catch {
      // Retry without webfont inlining in case a cross-origin stylesheet blocks CSS rules access
      dataUrl = await toPng(element, {
        ...baseOptions,
        skipFonts: true,
      });
    }

    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = sanitizeFilename(filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    for (let i = restoredStyles.length - 1; i >= 0; i -= 1) {
      const entry = restoredStyles[i];
      entry.node.style.overflow = entry.overflow;
      entry.node.style.maxWidth = entry.maxWidth;
      entry.node.style.width = entry.width;
      entry.node.style.minWidth = entry.minWidth;
    }
  }
}
