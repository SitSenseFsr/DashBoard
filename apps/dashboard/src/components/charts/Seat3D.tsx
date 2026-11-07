"use client";

import { useEffect, useMemo, useRef } from "react";
import { barnesGrid, makeBarnesKernel } from "@/lib/barnes";
import { heatRgb } from "@/lib/heatColor";

const CANVAS_PX = 640;
/** 압력 1일 때 꺼지는 깊이(좌판 한 변 대비) */
const DEPTH = 0.45;
const DEFAULT_VIEW = { azimuth: -0.35, elevation: 0.72 };
const ELEVATION_RANGE = [0.35, 1.45] as const;
/** 빛이 오는 방향(왼쪽 앞 위). 정규화해서 쓴다 */
const LIGHT = normalize([-0.45, -0.55, 0.7]);

type Vec3 = [number, number, number];

function normalize([x, y, z]: Vec3): Vec3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

interface View {
  azimuth: number;
  elevation: number;
}

/**
 * 좌판을 방석처럼 입체로 그린다. Barnes 24×24 값만큼 아래로 꺼지게 해서
 * 압력이 높은 곳은 깊게, 낮은 곳은 얕게 들어간다. 드래그하면 돌아가고 두 번 누르면 처음 각도로 돌아온다.
 * 좌표: X 왼쪽→오른쪽, Y 앞→뒤, Z 위. 기본 시점은 뒤쪽 위에서 앞을 내려다본다.
 */
export function Seat3D({ matrix, label }: { matrix: number[][]; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ ...DEFAULT_VIEW });
  const fieldRef = useRef<Float32Array | null>(null);
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const kernel = useMemo(() => (rows && cols ? makeBarnesKernel(rows, cols) : null), [rows, cols]);

  const draw = () => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    const field = fieldRef.current;
    if (!canvas || !ctx || !field || !kernel) return;
    drawSurface(ctx, canvas.width, field, kernel.n, view.current);
  };

  useEffect(() => {
    if (!kernel) return;
    fieldRef.current = barnesGrid(kernel, matrix, "fade");
    draw();
    // draw는 ref만 읽으므로 matrix, kernel이 바뀔 때만 다시 그리면 된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrix, kernel]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let last: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      const v = view.current;
      v.azimuth += (e.clientX - last.x) * 0.01;
      v.elevation = Math.min(ELEVATION_RANGE[1], Math.max(ELEVATION_RANGE[0], v.elevation + (e.clientY - last.y) * 0.01));
      last = { x: e.clientX, y: e.clientY };
      draw();
    };
    const up = () => {
      last = null;
    };
    const reset = () => {
      view.current = { ...DEFAULT_VIEW };
      draw();
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("dblclick", reset);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("dblclick", reset);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kernel]);

  return (
    <canvas
      ref={ref}
      width={CANVAS_PX}
      height={CANVAS_PX}
      role="img"
      aria-label={label}
      className="absolute inset-0 size-full cursor-grab touch-none select-none active:cursor-grabbing"
    />
  );
}

function drawSurface(ctx: CanvasRenderingContext2D, size: number, field: Float32Array, n: number, view: View) {
  const cosA = Math.cos(view.azimuth);
  const sinA = Math.sin(view.azimuth);
  const cosE = Math.cos(view.elevation);
  const sinE = Math.sin(view.elevation);
  const scale = size * 0.7;
  const cx = size / 2;
  const cy = size * 0.42;

  /** 월드 좌표 → [화면 x, 화면 y, 깊이(클수록 가깝다)] */
  const project = (x: number, y: number, z: number): Vec3 => {
    const rx = x * cosA - y * sinA;
    const ry = x * sinA + y * cosA;
    return [cx + rx * scale, cy + (ry * sinE - z * cosE) * scale, ry * cosE + z * sinE];
  };

  // 격자점 월드 좌표
  const wx = new Float32Array(n * n);
  const wy = new Float32Array(n * n);
  const wz = new Float32Array(n * n);
  const px = new Float32Array(n * n);
  const py = new Float32Array(n * n);
  const pd = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      wx[k] = (i + 0.5) / n - 0.5;
      wy[k] = (j + 0.5) / n - 0.5;
      wz[k] = -DEPTH * field[k];
      const [sx, sy, d] = project(wx[k], wy[k], wz[k]);
      px[k] = sx;
      py[k] = sy;
      pd[k] = d;
    }
  }

  // 사각형 면을 먼 것부터 그린다(화가 알고리즘)
  const quads: Array<{ k: number; depth: number }> = [];
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i;
      quads.push({ k, depth: (pd[k] + pd[k + 1] + pd[k + n] + pd[k + n + 1]) / 4 });
    }
  }
  quads.sort((a, b) => a.depth - b.depth);

  ctx.clearRect(0, 0, size, size);
  ctx.lineJoin = "round";
  for (const { k } of quads) {
    const a = k;
    const b = k + 1;
    const c = k + n + 1;
    const d = k + n;
    // 대각선 두 개의 외적으로 면의 법선을 구한다
    const d1: Vec3 = [wx[c] - wx[a], wy[c] - wy[a], wz[c] - wz[a]];
    const d2: Vec3 = [wx[d] - wx[b], wy[d] - wy[b], wz[d] - wz[b]];
    const nrm = normalize([
      d1[1] * d2[2] - d1[2] * d2[1],
      d1[2] * d2[0] - d1[0] * d2[2],
      d1[0] * d2[1] - d1[1] * d2[0],
    ]);
    const up = nrm[2] < 0 ? -1 : 1;
    const lambert = Math.max(0, up * (nrm[0] * LIGHT[0] + nrm[1] * LIGHT[1] + nrm[2] * LIGHT[2]));
    const shade = 0.35 + 0.65 * lambert;
    const v = (field[a] + field[b] + field[c] + field[d]) / 4;
    const [r, g, bl] = heatRgb(v);
    const color = `rgb(${Math.round(r * shade)} ${Math.round(g * shade)} ${Math.round(bl * shade)})`;
    ctx.beginPath();
    ctx.moveTo(px[a], py[a]);
    ctx.lineTo(px[b], py[b]);
    ctx.lineTo(px[c], py[c]);
    ctx.lineTo(px[d], py[d]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  // 좌판 테두리와 방향 라벨
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ].map(([x, y]) => project(x, y, 0));
  ctx.beginPath();
  corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(100, 116, 139, 0.7)";
  ctx.stroke();

  ctx.font = "600 22px Pretendard, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#64748B";
  const labels: Array<[string, number, number]> = [
    ["앞", 0, -0.6],
    ["뒤", 0, 0.6],
    ["좌", -0.6, 0],
    ["우", 0.6, 0],
  ];
  for (const [text, x, y] of labels) {
    const [sx, sy] = project(x, y, 0);
    ctx.fillText(text, sx, sy);
  }
}
