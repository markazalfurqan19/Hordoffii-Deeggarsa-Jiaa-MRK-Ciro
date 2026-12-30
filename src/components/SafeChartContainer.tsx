import React, { useLayoutEffect, useRef, useState } from 'react';
import { ResponsiveContainer } from 'recharts';

interface SafeChartContainerProps {
  className?: string;
  minWidth?: number;
  minHeight?: number;
  aspect?: number;
  maxHeight?: number;
  children: React.ReactElement;
}

/**
 * Safely wraps Recharts charts by enforcing explicit minHeight/aspect bounds
 * and measuring actual pixel dimensions via ResizeObserver before mounting
 * ResponsiveContainer, eliminating Recharts v3 "width(0) and height(0)"
 * warnings inside flex/grid/hidden/animated containers.
 */
export const SafeChartContainer: React.FC<SafeChartContainerProps> = ({
  className = '',
  minWidth = 0,
  minHeight = 240,
  aspect,
  maxHeight,
  children,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const resolvedMinWidth = Math.max(0, Math.floor(minWidth));
  const resolvedMinHeight = Math.max(1, Math.floor(minHeight));
  const resolvedAspect = aspect && aspect > 0 ? aspect : undefined;
  const resolvedMaxHeight =
    maxHeight && maxHeight > 0
      ? Math.max(resolvedMinHeight, Math.floor(maxHeight))
      : undefined;

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW > 0 && nextH > 0) {
        setSize((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH }
        );
      } else {
        setSize((prev) =>
          prev.width === 0 && prev.height === 0 ? prev : { width: 0, height: 0 }
        );
      }
    };

    updateSize();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }

    const observer = new ResizeObserver(() => {
      updateSize();
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  const canRender = size.width > 0 && size.height > 0;
  const clampedHeight = canRender
    ? Math.max(
        resolvedMinHeight,
        resolvedMaxHeight ? Math.min(size.height, resolvedMaxHeight) : size.height
      )
    : 0;
  // Preserve explicit aspect ratio when container width yields at least minHeight;
  // on narrow screens keep minHeight so charts never collapse into slivers.
  const effectiveAspect =
    canRender && resolvedAspect && size.width / resolvedAspect >= resolvedMinHeight
      ? resolvedAspect
      : undefined;

  return (
    <div
      ref={hostRef}
      className={className}
      style={{
        width: '100%',
        minWidth: resolvedMinWidth,
        minHeight: resolvedMinHeight,
        ...(resolvedAspect ? { aspectRatio: String(resolvedAspect) } : {}),
        ...(resolvedMaxHeight ? { maxHeight: resolvedMaxHeight } : {}),
      }}
    >
      {canRender ? (
        <ResponsiveContainer
          width={size.width}
          height={clampedHeight}
          minWidth={resolvedMinWidth}
          minHeight={resolvedMinHeight}
          aspect={effectiveAspect}
          maxHeight={resolvedMaxHeight}
        >
          {children}
        </ResponsiveContainer>
      ) : null}
    </div>
  );
};
