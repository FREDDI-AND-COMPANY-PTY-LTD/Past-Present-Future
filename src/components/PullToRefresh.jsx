import React, { useRef, useState } from 'react';
import { ArrowDown, Loader2 } from 'lucide-react';

const THRESHOLD = 70;
const MAX_PULL = 110;

// Native-feeling pull-to-refresh for the window-scrolled pages. It sits inside
// the page (below the fixed top bar) and only reacts when the page is already
// scrolled to the very top, so it never fights the sticky header or the tab bar.
export default function PullToRefresh({ onRefresh, children }) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(null);

  const atTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;

  const handleStart = (e) => {
    if (refreshing || !atTop()) return;
    startY.current = e.touches[0].clientY;
  };

  const handleMove = (e) => {
    if (startY.current === null || refreshing) return;
    const dy = e.touches[0].clientY - startY.current;
    if (dy <= 0 || !atTop()) {
      if (pull !== 0) setPull(0);
      return;
    }
    setPull(Math.min(MAX_PULL, dy * 0.55));
  };

  const handleEnd = async () => {
    if (startY.current === null) return;
    startY.current = null;
    if (pull >= THRESHOLD && !refreshing) {
      setRefreshing(true);
      setPull(THRESHOLD);
      try {
        await onRefresh?.();
      } finally {
        setRefreshing(false);
        setPull(0);
      }
      return;
    }
    setPull(0);
  };

  const visible = pull > 0 || refreshing;

  return (
    <div
      onTouchStart={handleStart}
      onTouchMove={handleMove}
      onTouchEnd={handleEnd}
      onTouchCancel={handleEnd}
      className="relative"
    >
      <div
        aria-hidden={!visible}
        className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex justify-center"
        style={{
          transform: `translateY(${Math.max(-40, pull - 44)}px)`,
          opacity: visible ? 1 : 0,
          transition: startY.current === null ? 'transform 0.2s ease, opacity 0.2s ease' : 'none',
        }}
      >
        <div className="w-10 h-10 rounded-full bg-[#1A1614] border border-[rgba(201,145,58,0.35)] flex items-center justify-center shadow-lg">
          {refreshing ? (
            <Loader2 size={17} className="text-gold animate-spin" />
          ) : (
            <ArrowDown
              size={17}
              className="text-gold transition-transform"
              style={{ transform: `rotate(${Math.min(180, (pull / THRESHOLD) * 180)}deg)` }}
            />
          )}
        </div>
      </div>
      <div
        className="overscroll-contain"
        style={{ transform: pull > 0 && !refreshing ? `translateY(${pull * 0.35}px)` : undefined }}
      >
        {children}
      </div>
    </div>
  );
}