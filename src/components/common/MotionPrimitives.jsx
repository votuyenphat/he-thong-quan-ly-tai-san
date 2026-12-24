// src/components/common/MotionPrimitives.jsx
import React, { useRef, useLayoutEffect, useState, useCallback } from 'react';

/**
 * SpotlightCard: Framer-style pointer-reactive radial spotlight + subtle Apple spring lift.
 * Uses direct DOM CSS variables (--mx, --my) inside rAF for zero-rerender 60fps interactivity.
 */
export function SpotlightCard({
  children,
  className = '',
  style = {},
  onClick,
  tilt = false,
  ...rest
}) {
  const cardRef = useRef(null);
  const rafRef = useRef(0);

  const handleMouseMove = useCallback(
    (e) => {
      const el = cardRef.current;
      if (!el) return;
      const clientX = e.clientX;
      const clientY = e.clientY;

      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        el.style.setProperty('--mx', `${x}px`);
        el.style.setProperty('--my', `${y}px`);
        el.style.setProperty('--spotlight-opacity', '1');

        if (tilt && rect.width > 0 && rect.height > 0) {
          const px = (x / rect.width - 0.5) * 2;
          const py = (y / rect.height - 0.5) * 2;
          el.style.setProperty('--tilt-x', `${(-py * 2.2).toFixed(2)}deg`);
          el.style.setProperty('--tilt-y', `${(px * 2.2).toFixed(2)}deg`);
        }
      });
    },
    [tilt]
  );

  const handleMouseLeave = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    el.style.setProperty('--spotlight-opacity', '0');
    if (tilt) {
      el.style.setProperty('--tilt-x', '0deg');
      el.style.setProperty('--tilt-y', '0deg');
    }
  }, [tilt]);

  return (
    <div
      ref={cardRef}
      className={`framer-spotlight-card ${tilt ? 'framer-tilt-enabled' : ''} ${className}`}
      style={style}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * SlidingSegmentedControl: Apple iOS/macOS pill + Framer shared-layout spring slider.
 */
export function SlidingSegmentedControl({ options, value, onChange, size = 'sm', ariaLabel }) {
  const containerRef = useRef(null);
  const itemRefs = useRef({});
  const [thumbStyle, setThumbStyle] = useState({ left: 0, width: 0, ready: false });

  const measure = useCallback(() => {
    const activeEl = itemRefs.current[value];
    const containerEl = containerRef.current;
    if (!activeEl || !containerEl) return;
    setThumbStyle({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const containerEl = containerRef.current;
    if (!containerEl || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(containerEl);
    return () => ro.disconnect();
  }, [measure, options]);

  return (
    <div
      ref={containerRef}
      className={`apple-segmented ${size === 'md' ? 'apple-segmented-md' : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      <div
        className="apple-segmented-thumb"
        style={{
          transform: `translate3d(${thumbStyle.left}px, 0, 0)`,
          width: `${thumbStyle.width}px`,
          opacity: thumbStyle.ready ? 1 : 0
        }}
        aria-hidden="true"
      />
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              if (node) itemRefs.current[opt.value] = node;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            title={opt.title}
            className={`apple-segmented-item ${isActive ? 'active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
