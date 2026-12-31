import { useEffect, useRef } from 'react';

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  color: string;
  alpha: number;
  aspect: number;
}

const CONFETTI_COLORS = ['#F5C428', '#FFD84D', '#60A5FA', '#34D399', '#F472B6', '#FFFFFF'];

interface ConfettiBurstProps {
  active: boolean;
}

export function ConfettiBurst({ active }: ConfettiBurstProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const particles: ConfettiParticle[] = Array.from({ length: 72 }, (_, idx) => {
      const fromLeft = idx % 2 === 0;
      const startX = fromLeft ? canvas.width * 0.2 : canvas.width * 0.8;
      const spreadAngle = fromLeft
        ? -Math.PI * (0.22 + Math.random() * 0.28)
        : -Math.PI * (0.5 + Math.random() * 0.28);
      const speed = 7 + Math.random() * 8;
      return {
        x: startX + (Math.random() - 0.5) * 120,
        y: canvas.height * 0.32 + (Math.random() - 0.5) * 40,
        vx: Math.cos(spreadAngle) * speed,
        vy: Math.sin(spreadAngle) * speed - 2,
        size: 6 + Math.random() * 5,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
        alpha: 1,
        aspect: 0.45 + Math.random() * 0.45,
      };
    });

    let rafId = 0;
    const startTime = performance.now();
    const maxDuration = 4200;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let alive = 0;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22; // gravity
        p.vx *= 0.99; // air drag
        p.rotation += p.vRot;
        if (elapsed > 2400) {
          p.alpha = Math.max(0, 1 - (elapsed - 2400) / 1800);
        }

        if (p.alpha > 0.01 && p.y < canvas.height + 30) {
          alive++;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -(p.size * p.aspect) / 2, p.size, p.size * p.aspect);
          ctx.restore();
        }
      }

      if (alive > 0 && elapsed < maxDuration) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    rafId = requestAnimationFrame(frame);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="no-print fixed inset-0 z-[70] pointer-events-none"
    />
  );
}
