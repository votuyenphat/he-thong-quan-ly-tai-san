// src/components/common/LoginChristmasDecor.jsx
import React, { useEffect, useRef } from 'react';

/**
 * Hiệu ứng tuyết rơi 60fps trên toàn màn hình đăng nhập.
 * Tự động điều chỉnh sắc độ bông tuyết giữa nền sáng (cột form trái) và nền xanh đêm (cột 3D phải).
 */
export function LoginSnowfallCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let animationFrameId = 0;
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

    const flakeCount = width < 768 ? 52 : 115;

    const createFlake = (initialRandomY = true) => {
      const depth = Math.random(); // 0 = xa, 1 = gần
      const isCrystal = depth > 0.84 && Math.random() > 0.45;
      return {
        x: Math.random() * width,
        y: initialRandomY ? Math.random() * height : -12 - Math.random() * 40,
        radius: isCrystal ? 4.2 + depth * 2.6 : 1.3 + depth * 3.1,
        speedY: 0.45 + depth * 1.25,
        speedX: (Math.random() - 0.5) * 0.45,
        swayAmp: 0.35 + depth * 0.85,
        swayFreq: 0.008 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.42 + depth * 0.5,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.018,
        isCrystal
      };
    };

    const flakes = Array.from({ length: flakeCount }, () => createFlake(true));

    const drawCrystalSnowflake = (x, y, r, angle, strokeColor, glowColor) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1, r * 0.2);
      ctx.lineCap = 'round';
      if (glowColor) {
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 4;
      }

      for (let i = 0; i < 6; i += 1) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        // Nhánh phụ nhỏ tạo hình bông tuyết 6 cánh
        const branchY = -r * 0.58;
        const branchLen = r * 0.34;
        ctx.moveTo(0, branchY);
        ctx.lineTo(-branchLen * 0.7, branchY - branchLen * 0.65);
        ctx.moveTo(0, branchY);
        ctx.lineTo(branchLen * 0.7, branchY - branchLen * 0.65);
        ctx.stroke();
        ctx.rotate(Math.PI / 3);
      }
      ctx.restore();
    };

    let tick = 0;

    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      const isDesktopSplit = width > 960;
      const splitX = width * 0.45;
      const mobileVisualHeight = width <= 480 ? 185 : 225;

      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.y += f.speedY;
        f.x += f.speedX + Math.sin(tick * f.swayFreq + f.phase) * f.swayAmp * 0.45;
        f.rotation += f.rotationSpeed;

        if (f.y > height + 14) {
          Object.assign(f, createFlake(false));
        }
        if (f.x > width + 14) f.x = -12;
        if (f.x < -14) f.x = width + 12;

        // Xác định bông tuyết đang bay trên vùng nền tối (3D phải) hay nền sáng (Form trái)
        const onDarkPanel = isDesktopSplit ? f.x >= splitX : f.y <= mobileVisualHeight;

        // Giảm nhẹ độ đậm ở ngay vùng trung tâm chữ/ô nhập liệu cột trái để không gây rối mắt
        let localAlpha = f.opacity;
        if (!onDarkPanel && isDesktopSplit) {
          const centerFormX = splitX * 0.5;
          const centerFormY = height * 0.5;
          const inFormBox =
            Math.abs(f.x - centerFormX) < 195 && Math.abs(f.y - centerFormY) < height * 0.28;
          if (inFormBox) {
            localAlpha *= 0.45;
          } else {
            localAlpha *= 0.85;
          }
        }

        if (f.isCrystal) {
          const stroke = onDarkPanel
            ? `rgba(255, 255, 255, ${Math.min(0.95, localAlpha)})`
            : `rgba(125, 166, 209, ${Math.min(0.78, localAlpha * 0.9)})`;
          const glow = onDarkPanel ? 'rgba(186, 230, 253, 0.55)' : 'rgba(255, 255, 255, 0.8)';
          drawCrystalSnowflake(f.x, f.y, f.radius, f.rotation, stroke, glow);
        } else {
          ctx.save();
          ctx.beginPath();
          const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * 1.35);
          if (onDarkPanel) {
            grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.98, localAlpha)})`);
            grad.addColorStop(0.6, `rgba(224, 242, 254, ${localAlpha * 0.72})`);
            grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
          } else {
            grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.95, localAlpha)})`);
            grad.addColorStop(0.55, `rgba(148, 184, 222, ${localAlpha * 0.62})`);
            grad.addColorStop(1, 'rgba(148, 184, 222, 0)');
          }
          ctx.fillStyle = grad;
          ctx.arc(f.x, f.y, f.radius * 1.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      animationFrameId = window.requestAnimationFrame(render);
    };

    animationFrameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="login-snowfall-canvas" aria-hidden="true" />;
}

/**
 * Chiếc mũ Ông già Noel đội lệch duyên dáng trên góc trái logo trường
 */
export function SantaHatDecoration() {
  return (
    <svg
      className="login-santa-hat"
      viewBox="0 0 128 112"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="santaRedBody" x1="26" y1="8" x2="94" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="50%" stopColor="#dc2626" />
          <stop offset="100%" stopColor="#991b1b" />
        </linearGradient>
        <linearGradient id="santaRedFold" x1="10" y1="16" x2="52" y2="78" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f87171" />
          <stop offset="52%" stopColor="#dc2626" />
          <stop offset="100%" stopColor="#7f1d1d" />
        </linearGradient>
        <linearGradient id="santaFurBrim" x1="28" y1="46" x2="110" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="68%" stopColor="#f8fafc" />
          <stop offset="100%" stopColor="#dbeafe" />
        </linearGradient>
        <radialGradient id="santaPom" cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#f1f5f9" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </radialGradient>
        <filter id="santaHatShadow" x="-18%" y="-18%" width="136%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#0f172a" floodOpacity="0.26" />
        </filter>
      </defs>

      <g filter="url(#santaHatShadow)">
        {/* Thân mũ đỏ chính phồng đầy đặn ôm theo vòm logo */}
        <path
          d="M34 58 C30 24, 56 5, 84 14 C98 19, 106 35, 108 54 C86 43, 58 45, 34 58 Z"
          fill="url(#santaRedBody)"
        />
        {/* Phần chóp mũ rủ mềm sang bên trái */}
        <path
          d="M72 11 C44 6, 19 23, 15 64 C23 62, 31 53, 40 41 C48 29, 59 20, 72 11 Z"
          fill="url(#santaRedFold)"
        />
        {/* Nếp gấp ánh sáng mềm trên thân mũ */}
        <path
          d="M44 38 C55 24, 71 18, 87 24"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Viền lông trắng xốp dày ôm vòng cung trên logo */}
        <path
          d="M28 60 C26 52, 34 46, 43 47 C49 42, 60 41, 68 44 C76 41, 86 42, 92 47 C101 46, 111 51, 112 59 C113 67, 104 71, 95 69 C87 65, 78 63, 68 63 C57 63, 47 65, 38 69 C30 71, 26 66, 28 60 Z"
          fill="url(#santaFurBrim)"
        />
        {/* Quả bông trắng tròn xốp rủ bên trái */}
        <circle cx="16" cy="70" r="12.5" fill="url(#santaPom)" />
      </g>
    </svg>
  );
}

/**
 * Cụm cành thông rậm + chuông vàng nơ đỏ (góc phải trên ô Email) & lá nhựa ruồi trái đỏ (góc trái dưới)
 */
export function EmailFestiveAccents() {
  return (
    <>
      <svg
        className="login-xmas-input-top-right"
        viewBox="0 0 138 62"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Lớp lá thông nền xanh trầm rậm rạp */}
        <g stroke="#14532d" strokeWidth="2.4" strokeLinecap="round">
          <path d="M12 18 Q62 11 112 20" strokeWidth="3.2" />
          <path d="M18 18 L8 12 M20 18 L11 23 M25 17 L16 9 M27 17 L19 25" />
          <path d="M33 16 L23 8 M35 16 L26 25 M41 15 L31 7 M43 16 L34 25" />
          <path d="M50 15 L40 6 M52 15 L43 25 M59 15 L49 6 M61 15 L52 25" />
          <path d="M68 15 L59 6 M70 16 L61 25 M77 16 L68 7 M79 17 L71 26" />
          <path d="M87 17 L79 8 M89 18 L82 27 M97 18 L90 9 M99 19 L93 28" />
          {/* Cành rủ bên phải */}
          <path d="M111 20 Q121 31 120 48" strokeWidth="2.8" />
          <path d="M115 26 L126 23 M115 27 L107 34 M118 34 L128 33 M118 35 L110 42 M120 42 L128 43" />
        </g>
        {/* Lớp lá thông non xanh tươi nổi khối */}
        <g stroke="#22c55e" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round">
          <path d="M22 17 L14 11 M38 15 L29 9 M55 15 L46 8 M73 16 L64 9 M91 17 L84 10 M116 30 L124 28" />
        </g>
        {/* Tuyết trắng phủ trên sống cành thông */}
        <path
          d="M18 14 Q38 9 58 12 M65 12 Q86 10 104 16"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.95"
        />

        {/* Chuông vàng đôi & nơ đỏ */}
        <g transform="translate(86, 15)">
          <g transform="rotate(-18 12 14)">
            <path
              d="M12 4 C7 4 5 9 4 16 L1.5 20.5 L22.5 20.5 L20 16 C19 9 17 4 12 4 Z"
              fill="#f59e0b"
              stroke="#b45309"
              strokeWidth="1"
            />
            <path d="M9 6 C8 10 7 14 6 18" stroke="#fef08a" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="12" cy="22" r="2.7" fill="#b45309" />
          </g>
          <g transform="translate(13.5, 1) rotate(16 12 14)">
            <path
              d="M12 4 C7 4 5 9 4 16 L1.5 20.5 L22.5 20.5 L20 16 C19 9 17 4 12 4 Z"
              fill="#fbbf24"
              stroke="#b45309"
              strokeWidth="1"
            />
            <path d="M9 6 C8 10 7 14 6 18" stroke="#fef9c3" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="12" cy="22" r="2.7" fill="#b45309" />
          </g>
          <path d="M18.5 6 C13 0.5 7.5 2.5 9.5 8 C11.5 11.5 16 9.5 18.5 7 Z" fill="#dc2626" />
          <path d="M19.5 6 C25 0.5 30.5 2.5 28.5 8 C26.5 11.5 22 9.5 19.5 7 Z" fill="#ef4444" />
          <path d="M17.5 8 L13 15.5 M20.5 8 L25 15.5" stroke="#b91c1c" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="19" cy="6.8" r="2.7" fill="#991b1b" />
        </g>
      </svg>

      <HollyCornerSprig />
    </>
  );
}

/**
 * Cụm cành thông rậm + bông tuyết pha lê (góc phải trên ô Mật khẩu) & lá nhựa ruồi trái đỏ (góc trái dưới)
 */
export function PasswordFestiveAccents() {
  return (
    <>
      <svg
        className="login-xmas-input-top-right"
        viewBox="0 0 138 62"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <g stroke="#14532d" strokeWidth="2.4" strokeLinecap="round">
          <path d="M16 18 Q64 11 112 20" strokeWidth="3.2" />
          <path d="M22 18 L12 12 M24 18 L15 23 M30 17 L21 9 M32 17 L24 25" />
          <path d="M39 16 L29 8 M41 16 L32 25 M48 15 L38 7 M50 16 L41 25" />
          <path d="M57 15 L47 6 M59 15 L50 25 M66 15 L56 6 M68 15 L59 25" />
          <path d="M75 15 L66 6 M77 16 L68 25 M85 16 L76 7 M87 17 L79 26" />
          <path d="M95 17 L87 8 M97 18 L90 27" />
          <path d="M111 20 Q121 31 120 48" strokeWidth="2.8" />
          <path d="M115 26 L126 23 M115 27 L107 34 M118 34 L128 33 M118 35 L110 42 M120 42 L128 43" />
        </g>
        <g stroke="#22c55e" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round">
          <path d="M26 17 L18 11 M43 15 L34 9 M61 15 L52 8 M79 16 L70 9 M116 30 L124 28" />
        </g>
        <path
          d="M22 14 Q42 9 62 12 M70 12 Q88 10 105 16"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.95"
        />

        {/* Bông tuyết pha lê trắng góc phải */}
        <g transform="translate(115, 19)" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="0" cy="0" r="11" fill="#e0f2fe" fillOpacity="0.78" stroke="none" />
          <path d="M0 -10 L0 10 M-8.6 -5 L8.6 5 M-8.6 5 L8.6 -5" stroke="#38bdf8" strokeWidth="2.8" opacity="0.5" />
          <path d="M0 -9.2 L0 9.2 M-8 -4.6 L8 4.6 M-8 4.6 L8 -4.6" stroke="#ffffff" strokeWidth="1.9" />
          <circle cx="0" cy="0" r="2.2" fill="#ffffff" stroke="#7dd3fc" strokeWidth="1" />
        </g>
      </svg>

      <HollyCornerSprig />
    </>
  );
}

function HollyCornerSprig() {
  return (
    <svg
      className="login-xmas-input-bottom-left"
      viewBox="0 0 46 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M15 24 C8 22 4 16 5 9 C10 11 15 11 19 16 C20 19 18 22 15 24 Z"
        fill="#15803d"
        stroke="#14532d"
        strokeWidth="1"
      />
      <path
        d="M18 25 C23 30 31 30 37 26 C33 21 29 19 23 19 C20 20 18 22 18 25 Z"
        fill="#166534"
        stroke="#14532d"
        strokeWidth="1"
      />
      <circle cx="15.5" cy="22.5" r="3.5" fill="#dc2626" />
      <circle cx="20.5" cy="24.5" r="3.2" fill="#ef4444" />
      <circle cx="18.2" cy="19.2" r="3.1" fill="#b91c1c" />
      <circle cx="14.5" cy="21.5" r="1" fill="#fecaca" />
      <circle cx="19.7" cy="23.6" r="0.9" fill="#fecaca" />
    </svg>
  );
}

/**
 * Lớp tuyết trắng xốp đọng tự nhiên trên hai bên mép trên nút Đăng Nhập xanh lá thông
 */
export function SubmitButtonSnowCap() {
  return (
    <svg
      className="login-btn-snow-cap"
      viewBox="0 0 400 28"
      preserveAspectRatio="none"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="btnSnowGrad" x1="0" y1="0" x2="0" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="68%" stopColor="#f8fafc" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
      </defs>
      {/* Mảng tuyết xốp đọng bên vai trái nút */}
      <path
        d="M2 19 C2 8, 16 3, 38 4 C64 5, 86 1, 114 5 C128 7, 136 12, 130 16 C112 18, 92 14, 70 18 C46 22, 18 16, 2 19 Z"
        fill="url(#btnSnowGrad)"
      />
      {/* Mảng tuyết xốp đọng bên vai phải nút */}
      <path
        d="M266 15 C274 8, 294 3, 320 4 C346 5, 368 1, 390 5 C398 7, 400 13, 396 19 C380 17, 360 15, 336 19 C310 22, 284 17, 266 15 Z"
        fill="url(#btnSnowGrad)"
      />
    </svg>
  );
}
