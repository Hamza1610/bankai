import React from 'react';

interface SplitHandleProps {
  orientation: 'vertical' | 'horizontal';
  onDelta: (deltaPx: number) => void;
  onReset?: () => void;
  ariaLabel: string;
}

/**
 * Draggable splitter handle between resizable IDE panes.
 * orientation="vertical" resizes left/right panes along clientX;
 * orientation="horizontal" resizes top/bottom panes along clientY.
 */
export const SplitHandle: React.FC<SplitHandleProps> = ({
  orientation,
  onDelta,
  onReset,
  ariaLabel,
}) => {
  const isVertical = orientation === 'vertical';

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    let lastCoord = isVertical ? e.clientX : e.clientY;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = isVertical ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const current = isVertical ? ev.clientX : ev.clientY;
      const delta = current - lastCoord;
      if (delta !== 0) {
        lastCoord = current;
        onDelta(delta);
      }
    };

    const onUp = () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 12;
    if (isVertical && e.key === 'ArrowRight') {
      e.preventDefault();
      onDelta(step);
    } else if (isVertical && e.key === 'ArrowLeft') {
      e.preventDefault();
      onDelta(-step);
    } else if (!isVertical && e.key === 'ArrowDown') {
      e.preventDefault();
      onDelta(step);
    } else if (!isVertical && e.key === 'ArrowUp') {
      e.preventDefault();
      onDelta(-step);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={ariaLabel}
      tabIndex={0}
      onMouseDown={handleMouseDown}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'none' }}
      className={`shrink-0 transition-colors focus:outline-none focus:bg-accent-blue hover:bg-accent-blue/70 bg-app-border ${
        isVertical ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'
      }`}
    />
  );
};
