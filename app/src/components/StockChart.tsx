'use client';

import React, { useId } from 'react';
import type { Stock } from '@/lib/mock/data';

function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildSeries(stock: Stock, points = 36) {
  const rng = makeRng(hashString(stock.code));
  const start = stock.prevPrice || stock.price;
  const end = stock.price;
  const walk: number[] = [0];
  for (let i = 1; i < points; i++) {
    const drift = (rng() - 0.5) * 2;
    walk.push(walk[i - 1] + drift);
  }
  const last = walk[points - 1] || 1;
  const amp = start * 0.05;
  const series = walk.map((w, i) => {
    const t = i / (points - 1);
    const base = start + (end - start) * t;
    const noise = (w - last * t) * (amp / points) * 3.2;
    return Math.max(1, Math.round(base + noise));
  });
  series[0] = start;
  series[points - 1] = end;
  const volumes = Array.from({ length: points }, (_, i) => {
    const base = 0.25 + rng() * 0.75;
    const spike = i > points * 0.72 && rng() > 0.55 ? 1.4 : 1;
    return Math.min(1, base * spike);
  });
  return { series, volumes };
}

export function StockChart({ stock }: { stock: Stock }) {
  const patternId = useId().replace(/:/g, '');
  const { series, volumes } = buildSeries(stock);
  const W = 420;
  const H = 190;
  const left = 8;
  const right = W - 8;
  const top = 12;
  const bottom = 132;
  const volTop = 144;
  const volBottom = 178;

  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const stepX = (right - left) / (series.length - 1);
  const yOf = (price: number) => bottom - ((price - min) / span) * (bottom - top);
  const xOf = (i: number) => left + stepX * i;

  const up = stock.changeRate >= 0;
  const color = stock.changeRate === 0 ? '#7A6A52' : up ? '#E53935' : '#1E88E5';
  const fill = stock.changeRate === 0 ? '#C9BFA9' : up ? '#FFCDD2' : '#BBDEFB';

  // Stepped path
  let d = `M ${xOf(0).toFixed(1)} ${yOf(series[0]).toFixed(1)}`;
  for (let i = 1; i < series.length; i++) {
    const x = xOf(i).toFixed(1);
    d += ` H ${x} V ${yOf(series[i]).toFixed(1)}`;
  }
  const areaD = `${d} L ${right.toFixed(1)} ${bottom} L ${left.toFixed(1)} ${bottom} Z`;

  const volW = stepX * 0.62;

  return (
    <div className="pixel-inset relative w-full overflow-hidden p-1.5">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pixelated block h-auto w-full"
        shapeRendering="crispEdges"
        role="img"
        aria-label={`${stock.name} chart`}
      >
        <defs>
          <pattern id={patternId} width="12" height="12" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="1" height="1" fill="#B99A5B" opacity="0.55" />
          </pattern>
        </defs>
        <rect x="0" y="0" width={W} height={H} fill="#FFF9E8" />
        <rect x={left} y={top - 4} width={right - left} height={bottom - top + 8} fill={`url(#${patternId})`} />
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = top + (bottom - top) * t;
          return (
            <line
              key={t}
              x1={left}
              x2={right}
              y1={y}
              y2={y}
              stroke="#C9B48A"
              strokeWidth="1"
              strokeDasharray="2 4"
            />
          );
        })}
        {[0, 1, 2, 3, 4].map((i) => {
          const x = left + ((right - left) * i) / 4;
          return (
            <line
              key={i}
              x1={x}
              x2={x}
              y1={top}
              y2={bottom}
              stroke="#D8C79E"
              strokeWidth="1"
              strokeDasharray="2 5"
            />
          );
        })}
        <path d={areaD} fill={fill} opacity="0.55" />
        <path d={d} fill="none" stroke={color} strokeWidth="2.6" strokeLinejoin="miter" />
        {series.map((p, i) =>
          i % 2 === 1 || i === series.length - 1 ? (
            <rect
              key={i}
              x={xOf(i) - 2}
              y={yOf(p) - 2}
              width="4"
              height="4"
              fill={color}
              stroke="#FFF9E8"
              strokeWidth="0.6"
            />
          ) : null,
        )}
        {/* last point marker */}
        <rect
          x={xOf(series.length - 1) - 3.5}
          y={yOf(series[series.length - 1]) - 3.5}
          width="7"
          height="7"
          fill={color}
          stroke="#2A2318"
          strokeWidth="1"
        />
        {/* volume bars */}
        {volumes.map((v, i) => {
          const h = Math.max(2, (volBottom - volTop) * v);
          return (
            <rect
              key={`v-${i}`}
              x={xOf(i) - volW / 2}
              y={volBottom - h}
              width={volW}
              height={h}
              fill={color}
              opacity="0.4"
            />
          );
        })}
        <line
          x1={left}
          x2={right}
          y1={volBottom + 3}
          y2={volBottom + 3}
          stroke="#B99A5B"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}

export default StockChart;
