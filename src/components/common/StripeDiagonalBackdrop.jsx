// src/components/common/StripeDiagonalBackdrop.jsx
import React, { useEffect, useRef } from 'react';

/**
 * StripeDiagonalBackdrop:
 * - Nền chéo Stripe sắc nét 4K: xanh navy đậm -> tím indigo -> xanh cyan sáng ở biên chéo, phía dưới trắng tinh khiết
 * - Các đường line mảnh chạy chéo song song (-15deg) kèm điểm sáng chuyển động mượt mà 60fps (Retina DPR)
 */
export default function StripeDiagonalBackdrop() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    // Các đường line chéo mượt mà khớp góc nghiêng -15deg của nền Stripe
    const lines = [
      { yStart: 0.56, yEnd: 0.04, opacity: 0.24, width: 1.1, speed: 0.0022, offset: 0.12, hasNode: true, nodeSize: 2.8 },
      { yStart: 0.68, yEnd: 0.16, opacity: 0.18, width: 1.0, speed: 0.0017, offset: 0.58, hasNode: true, nodeSize: 2.2 },
      { yStart: 0.42, yEnd: -0.08, opacity: 0.16, width: 0.95, speed: 0.0025, offset: 0.36, hasNode: true, nodeSize: 2.5 },
      { yStart: 0.77, yEnd: 0.26, opacity: 0.32, width: 1.35, speed: 0.0028, offset: 0.76, hasNode: true, nodeSize: 3.1 },
      { yStart: 0.84, yEnd: 0.33, opacity: 0.22, width: 1.05, speed: 0.0019, offset: 0.25, hasNode: true, nodeSize: 2.1 }
    ];

    let clock = 0;

    const render = () => {
      clock += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const x1 = -0.05 * width;
        const y1 = line.yStart * height;
        const x2 = 1.05 * width;
        const y2 = line.yEnd * height;

        // Vẽ đường line nền tĩnh mảnh sắc nét
        const lineGrad = ctx.createLinearGradient(x1, y1, x2, y2);
        lineGrad.addColorStop(0, `rgba(255, 255, 255, 0)`);
        lineGrad.addColorStop(0.2, `rgba(205, 228, 255, ${line.opacity})`);
        lineGrad.addColorStop(0.75, `rgba(255, 255, 255, ${line.opacity * 1.15})`);
        lineGrad.addColorStop(1, `rgba(255, 255, 255, 0)`);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = line.width;
        ctx.stroke();

        // Điểm sáng + vệt sao chổi trượt mượt mà dọc theo đường line
        if (line.hasNode) {
          const progress = prefersReducedMotion
            ? line.offset
            : (line.offset + clock * line.speed) % 1.24 - 0.12;

          const nx = x1 + (x2 - x1) * progress;
          const ny = y1 + (y2 - y1) * progress;

          const tailLen = 0.14;
          const tx = x1 + (x2 - x1) * (progress - tailLen);
          const ty = y1 + (y2 - y1) * (progress - tailLen);

          const trailGrad = ctx.createLinearGradient(tx, ty, nx, ny);
          trailGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          trailGrad.addColorStop(0.65, 'rgba(186, 230, 253, 0.45)');
          trailGrad.addColorStop(1, 'rgba(255, 255, 255, 0.96)');

          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(nx, ny);
          ctx.strokeStyle = trailGrad;
          ctx.lineWidth = line.width * 1.65;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Quầng sáng dịu xung quanh điểm nút
          const glow = ctx.createRadialGradient(nx, ny, 0, nx, ny, line.nodeSize * 6.5);
          glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          glow.addColorStop(0.32, 'rgba(147, 217, 255, 0.55)');
          glow.addColorStop(1, 'rgba(99, 102, 241, 0)');

          ctx.beginPath();
          ctx.arc(nx, ny, line.nodeSize * 6.5, 0, Math.PI * 2);
          ctx.fillStyle = glow;
          ctx.fill();

          // Lõi hạt sáng sắc nét
          ctx.beginPath();
          ctx.arc(nx, ny, line.nodeSize, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="stripe-photo-bg-stage" aria-hidden="true">
      {/* Lớp SVG nền chéo Stripe 4K với các dải lụa gradient sống động */}
      <svg
        className="stripe-diagonal-svg"
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="stripeWhiteBase" x1="0%" y1="60%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#eff6ff" />
            <stop offset="42%" stopColor="#f8fbff" />
            <stop offset="100%" stopColor="#ffffff" />
          </linearGradient>

          <linearGradient id="stripeHeroGrad" x1="0%" y1="0%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#081a4b" />
            <stop offset="28%" stopColor="#1b3498" />
            <stop offset="60%" stopColor="#4c4be2" />
            <stop offset="84%" stopColor="#5c7bf5" />
            <stop offset="100%" stopColor="#85dcff" />
          </linearGradient>

          <linearGradient id="stripeVioletRibbon" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="rgba(99, 91, 255, 0.1)" />
            <stop offset="50%" stopColor="rgba(124, 92, 255, 0.42)" />
            <stop offset="100%" stopColor="rgba(110, 212, 255, 0.35)" />
          </linearGradient>

          <linearGradient id="stripeCyanEdge" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(125, 211, 252, 0.28)" />
            <stop offset="50%" stopColor="rgba(56, 189, 248, 0.62)" />
            <stop offset="100%" stopColor="rgba(186, 230, 253, 0.85)" />
          </linearGradient>

          <linearGradient id="stripeBeamSweep" x1="-30%" y1="0%" x2="20%" y2="0%">
            <stop offset="0%" stopColor="rgba(255,255,255,0)" />
            <stop offset="50%" stopColor="rgba(186,230,253,0.45)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            <animate attributeName="x1" values="-40%;120%" dur="6.5s" repeatCount="indefinite" />
            <animate attributeName="x2" values="10%;170%" dur="6.5s" repeatCount="indefinite" />
          </linearGradient>
        </defs>

        {/* Vùng nền trắng phía dưới */}
        <rect width="1440" height="900" fill="url(#stripeWhiteBase)" />

        {/* Khối nền xanh-tím-cyan cắt chéo đặc trưng của Stripe */}
        <path d="M0,0 L1440,0 L1440,260 L0,695 Z" fill="url(#stripeHeroGrad)" />

        {/* Dải lụa tím chuyển động nhẹ bên trong khối chéo */}
        <path fill="url(#stripeVioletRibbon)">
          <animate
            attributeName="d"
            dur="12s"
            repeatCount="indefinite"
            values="
              M0,475 L1440,75 L1440,235 L0,655 Z;
              M0,492 L1440,62 L1440,248 L0,668 Z;
              M0,475 L1440,75 L1440,235 L0,655 Z
            "
          />
        </path>

        {/* Dải lụa xanh cyan sáng sát mép đường cắt chéo */}
        <path fill="url(#stripeCyanEdge)">
          <animate
            attributeName="d"
            dur="10s"
            repeatCount="indefinite"
            values="
              M0,655 L1440,218 L1440,262 L0,696 Z;
              M0,645 L1440,226 L1440,264 L0,695 Z;
              M0,655 L1440,218 L1440,262 L0,696 Z
            "
          />
        </path>

        {/* Luồng ánh sáng quét mượt dọc theo mép chéo */}
        <path
          d="M-30,702 L1470,252"
          fill="none"
          stroke="url(#stripeBeamSweep)"
          strokeWidth="6"
        />
      </svg>

      {/* Canvas đường line mảnh & hạt sáng trượt 60fps */}
      <canvas ref={canvasRef} className="stripe-lines-canvas" />
    </div>
  );
}
