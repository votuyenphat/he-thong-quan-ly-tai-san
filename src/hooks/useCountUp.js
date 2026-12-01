// src/hooks/useCountUp.js
import { useEffect, useRef, useState } from 'react';

/**
 * Hiệu ứng đếm số tăng/giảm mượt mà bằng requestAnimationFrame (60fps, 0 thư viện ngoài).
 * Tự động tôn trọng cài đặt prefers-reduced-motion của hệ điều hành.
 */
export function useCountUp(targetValue, duration = 650) {
  const numericTarget = Number(targetValue) || 0;
  const [displayValue, setDisplayValue] = useState(0);
  const previousTargetRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') {
      setDisplayValue(numericTarget);
      previousTargetRef.current = numericTarget;
      return;
    }

    const prefersReducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || duration <= 0) {
      setDisplayValue(numericTarget);
      previousTargetRef.current = numericTarget;
      return;
    }

    const startValue = previousTargetRef.current;
    const delta = numericTarget - startValue;

    if (delta === 0) {
      setDisplayValue(numericTarget);
      return;
    }

    let animationFrameId = null;
    let startTime = null;

    const step = (timestamp) => {
      if (startTime === null) startTime = timestamp;
      const elapsed = timestamp - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // Đường cong giảm tốc mượt easeOutQuart
      const eased = 1 - Math.pow(1 - progress, 4);
      const current = Math.round(startValue + delta * eased);

      setDisplayValue(current);

      if (progress < 1) {
        animationFrameId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(numericTarget);
        previousTargetRef.current = numericTarget;
      }
    };

    animationFrameId = window.requestAnimationFrame(step);

    return () => {
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
      }
      previousTargetRef.current = numericTarget;
    };
  }, [numericTarget, duration]);

  return displayValue;
}
