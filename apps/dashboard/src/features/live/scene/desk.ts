import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * 책상 치수(미터). 앉은 사람은 +z를 보고, 의자는 원점에 있다.
 * - near: 상판에서 사람 쪽 가장자리의 z. 허벅지 위에 올린 손과 팔뚝이 상판에 닿지 않게 무릎 바로 앞에 둔다.
 * - top: 상판 윗면 높이. 무릎(약 0.55~0.6)이 상판 아래로 들어간다.
 */
export const DESK = { w: 1.04, d: 0.52, top: 0.74, t: 0.012, near: 0.44 } as const;

const BAR = 0.028; // 다리와 가로대의 굵기

export interface DeskMaterials {
  /** 다리와 가로대(의자의 금속과 같은 재질) */
  frame: THREE.Material;
  /** 키보드처럼 어두운 물건 */
  dark: THREE.Material;
  /** 앞 가장자리의 가는 빛 띠(의자 좌판 띠와 같은 재질) */
  glow: THREE.Material;
}

/**
 * 아바타 앞에 놓는 책상을 코드로 만든다(의자와 같은 방식, 외부 모델 파일 없음).
 * 상판은 유리다. 불투명하면 정면·기본 시점에서 좌판의 압력 지도와 다리를 가린다.
 * 상판 위에는 키보드, 컵, 모니터를 둔다. 모니터는 카메라가 정면으로 오면 아바타를 가리므로
 * 그때만 비쳐 보이게 한다(`updateDesk`).
 */
export function buildDesk(mats: DeskMaterials): THREE.Group {
  const desk = new THREE.Group();
  desk.name = "desk";
  const zMid = DESK.near + DESK.d / 2;
  const under = DESK.top - DESK.t; // 상판 아랫면

  const glass = new THREE.Mesh(
    new RoundedBoxGeometry(DESK.w, DESK.t, DESK.d, 3, 0.005),
    new THREE.MeshPhysicalMaterial({
      color: 0xbfe9f2,
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      depthWrite: false, // 뒤에 있는 반투명 아바타·잔상이 유리에 잘리지 않게
    }),
  );
  glass.position.set(0, DESK.top - DESK.t / 2, zMid);
  glass.renderOrder = 2;
  desk.add(glass);

  const solid: THREE.Mesh[] = [];
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, mat = mats.frame) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.3), mat);
    m.position.set(x, y, z);
    solid.push(m);
    return m;
  };

  // 양옆 틀은 ㄷ자다: 다리는 사람 반대편에만 세우고, 위 가로대(상판 받침)와 바닥 가로대가 사람 쪽으로 뻗는다.
  // 사람 쪽에 다리가 없어야 기본 시점에서 아바타의 다리와 좌판을 가리지 않는다
  const sideX = DESK.w / 2 - 0.05;
  const farZ = DESK.near + DESK.d - 0.05;
  for (const x of [-sideX, sideX]) {
    bar(BAR, under, BAR, x, under / 2, farZ);
    bar(BAR, BAR, DESK.d - 0.04, x, under - BAR / 2, zMid);
    bar(BAR + 0.012, 0.02, DESK.d - 0.1, x, 0.01, zMid + 0.04, mats.dark);
  }
  // 사람 반대편 위쪽 가로대가 양옆 틀을 잇는다. 낮은 가로대는 카메라와 아바타의 발 사이에 놓여서 두지 않는다
  bar(sideX * 2, BAR, BAR, 0, under - BAR / 2, farZ);

  // 사람 쪽 가장자리 아래의 가는 빛 띠
  bar(DESK.w - 0.14, 0.004, 0.006, 0, under - 0.002, DESK.near + 0.012, mats.glow);

  // 상판 위의 낮은 물건
  bar(0.34, 0.012, 0.115, 0, DESK.top + 0.006, DESK.near + 0.22, mats.dark);
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.033, 0.085, 28),
    new THREE.MeshStandardMaterial({ color: 0xd9dee4, metalness: 0.05, roughness: 0.45 }),
  );
  mug.position.set(0.36, DESK.top + 0.0425, DESK.near + 0.3);
  solid.push(mug);

  for (const m of solid) {
    m.castShadow = m.receiveShadow = true;
    desk.add(m);
  }
  desk.add(buildMonitor(mats));
  return desk;
}

/** 모니터 치수(미터). 화면은 사람 쪽(−z)을 본다 */
const MONITOR = { w: 0.52, h: 0.31, t: 0.016, lift: 0.1, z: DESK.near + DESK.d - 0.13 } as const;
/** 카메라가 정면에서 이 각도(rad)보다 옆으로 돌면 모니터가 비치지 않고, FADE_FROM 안쪽이면 가장 많이 비친다 */
const FADE_TO = 0.5;
const FADE_FROM = 0.16;
const FADE_MIN_OPACITY = 0.16;

/** 모니터 앞면 화면 텍스처(다크 관제/워크스페이스 UI)를 캔버스에 그린다 */
function createMonitorScreenTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const W = 1024;
  const H = 592;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rrect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  // 1. 깊은 다크 슬레이트 배경 + 은은한 청록/블루 앰비언트 글로우
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#080d13");
  bg.addColorStop(0.55, "#0b121b");
  bg.addColorStop(1, "#091018");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glowTL = ctx.createRadialGradient(180, 110, 10, 180, 110, 420);
  glowTL.addColorStop(0, "rgba(56, 224, 200, 0.14)");
  glowTL.addColorStop(1, "rgba(56, 224, 200, 0)");
  ctx.fillStyle = glowTL;
  ctx.fillRect(0, 0, W, H);

  const glowBR = ctx.createRadialGradient(840, 480, 10, 840, 480, 380);
  glowBR.addColorStop(0, "rgba(56, 189, 248, 0.12)");
  glowBR.addColorStop(1, "rgba(56, 189, 248, 0)");
  ctx.fillStyle = glowBR;
  ctx.fillRect(0, 0, W, H);

  // 배경 미세 도트 그리드
  ctx.fillStyle = "rgba(148, 197, 214, 0.055)";
  for (let gx = 24; gx < W; gx += 32) {
    for (let gy = 56; gy < H; gy += 32) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // 2. 상단 글래스 탑바
  ctx.fillStyle = "rgba(15, 23, 34, 0.85)";
  ctx.fillRect(0, 0, W, 42);
  ctx.fillStyle = "rgba(148, 210, 224, 0.14)";
  ctx.fillRect(0, 42, W, 1);

  // 윈도우 도트(절제된 다크 톤)
  const dots = ["#f87171", "#fbbf24", "#34d399"];
  dots.forEach((c, i) => {
    ctx.beginPath();
    ctx.arc(24 + i * 18, 21, 5, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.globalAlpha = 0.85;
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // 브랜드/워크스페이스 텍스트
  ctx.font = "600 13px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#38e0c8";
  ctx.fillText("SITSENSE", 88, 25);
  ctx.fillStyle = "rgba(203, 213, 225, 0.55)";
  ctx.font = "500 12px system-ui, -apple-system, sans-serif";
  ctx.fillText("WORKSPACE  /  POSTURE STUDIO", 162, 25);

  // 상단 중앙 미니멀 커맨드 바
  rrect(418, 10, 230, 22, 11);
  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 210, 224, 0.14)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
  ctx.font = "500 11px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText("⌘K   Search sessions, metrics...", 434, 24.5);

  // 상단 우측 LIVE 배지 + 시계
  rrect(860, 11, 66, 20, 10);
  ctx.fillStyle = "rgba(56, 224, 200, 0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 224, 200, 0.35)";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(874, 21, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "#38e0c8";
  ctx.fill();
  ctx.fillStyle = "#99f6e4";
  ctx.font = "600 11px ui-monospace, monospace";
  ctx.fillText("LIVE", 884, 25);

  ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
  ctx.font = "500 12px ui-monospace, monospace";
  ctx.fillText("09:42", 948, 25);

  // 3. 좌측 슬림 사이드바
  ctx.fillStyle = "rgba(12, 19, 28, 0.78)";
  ctx.fillRect(0, 43, 66, H - 43);
  ctx.fillStyle = "rgba(148, 210, 224, 0.1)";
  ctx.fillRect(66, 43, 1, H - 43);

  for (let i = 0; i < 5; i++) {
    const iy = 72 + i * 54;
    const active = i === 0;
    if (active) {
      rrect(13, iy - 6, 40, 38, 10);
      ctx.fillStyle = "rgba(56, 224, 200, 0.16)";
      ctx.fill();
      ctx.strokeStyle = "rgba(56, 224, 200, 0.42)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#38e0c8";
      rrect(0, iy + 2, 3.5, 22, 2);
      ctx.fill();
    }
    // 미니멀 아이콘 블록
    rrect(24, iy + 4, 18, 18, 5);
    ctx.strokeStyle = active ? "#5eead4" : "rgba(148, 163, 184, 0.42)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    if (active) {
      ctx.fillStyle = "rgba(56, 224, 200, 0.35)";
      ctx.fill();
    }
  }

  // 카드 헬퍼
  const drawCard = (x: number, y: number, w: number, h: number, title: string, tag?: string) => {
    rrect(x, y, w, h, 14);
    const cardGrad = ctx.createLinearGradient(x, y, x, y + h);
    cardGrad.addColorStop(0, "rgba(19, 29, 42, 0.92)");
    cardGrad.addColorStop(1, "rgba(13, 20, 30, 0.94)");
    ctx.fillStyle = cardGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 210, 224, 0.15)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "rgba(226, 232, 240, 0.86)";
    ctx.font = "600 13px system-ui, -apple-system, sans-serif";
    ctx.fillText(title, x + 18, y + 26);

    if (tag) {
      ctx.fillStyle = "rgba(56, 224, 200, 0.85)";
      ctx.font = "500 11px ui-monospace, monospace";
      const tw = ctx.measureText(tag).width;
      ctx.fillText(tag, x + w - tw - 18, y + 25);
    }
  };

  // 4. 좌측 상단 메인 차트 카드 (실시간 시그널 웨이브)
  const c1 = { x: 88, y: 64, w: 584, h: 244 };
  drawCard(c1.x, c1.y, c1.w, c1.h, "REALTIME BALANCE SIGNAL", "20 Hz · SYNCED");

  // 차트 격자
  const plot = { x: c1.x + 22, y: c1.y + 50, w: c1.w - 44, h: c1.h - 74 };
  ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
  ctx.lineWidth = 1;
  for (let r = 0; r <= 4; r++) {
    const gy = plot.y + (plot.h * r) / 4;
    ctx.beginPath();
    ctx.moveTo(plot.x, gy);
    ctx.lineTo(plot.x + plot.w, gy);
    ctx.stroke();
  }

  // 보조 곡선 (스카이블루)
  const wave2 = [0.62, 0.56, 0.68, 0.6, 0.48, 0.52, 0.42, 0.46, 0.36, 0.4, 0.32, 0.37, 0.3];
  ctx.beginPath();
  wave2.forEach((v, i) => {
    const px = plot.x + (plot.w * i) / (wave2.length - 1);
    const py = plot.y + plot.h * v;
    if (i === 0) ctx.moveTo(px, py);
    else {
      const prevX = plot.x + (plot.w * (i - 1)) / (wave2.length - 1);
      const prevY = plot.y + plot.h * wave2[i - 1];
      const cx = (prevX + px) / 2;
      ctx.bezierCurveTo(cx, prevY, cx, py, px, py);
    }
  });
  ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 메인 곡선 (청록) + 아래 영역 그라데이션
  const wave1 = [0.74, 0.64, 0.52, 0.58, 0.36, 0.42, 0.28, 0.34, 0.22, 0.29, 0.19, 0.24, 0.16];
  const traceWave = () => {
    ctx.beginPath();
    wave1.forEach((v, i) => {
      const px = plot.x + (plot.w * i) / (wave1.length - 1);
      const py = plot.y + plot.h * v;
      if (i === 0) ctx.moveTo(px, py);
      else {
        const prevX = plot.x + (plot.w * (i - 1)) / (wave1.length - 1);
        const prevY = plot.y + plot.h * wave1[i - 1];
        const cx = (prevX + px) / 2;
        ctx.bezierCurveTo(cx, prevY, cx, py, px, py);
      }
    });
  };
  traceWave();
  ctx.lineTo(plot.x + plot.w, plot.y + plot.h);
  ctx.lineTo(plot.x, plot.y + plot.h);
  ctx.closePath();
  const areaGrad = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.h);
  areaGrad.addColorStop(0, "rgba(56, 224, 200, 0.32)");
  areaGrad.addColorStop(1, "rgba(56, 224, 200, 0.0)");
  ctx.fillStyle = areaGrad;
  ctx.fill();

  traceWave();
  ctx.strokeStyle = "#38e0c8";
  ctx.lineWidth = 3;
  ctx.stroke();

  // 강조 노드 + 수직 가이드선
  const hiIdx = 8;
  const hiX = plot.x + (plot.w * hiIdx) / (wave1.length - 1);
  const hiY = plot.y + plot.h * wave1[hiIdx];
  ctx.strokeStyle = "rgba(56, 224, 200, 0.3)";
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hiX, hiY);
  ctx.lineTo(hiX, plot.y + plot.h);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(hiX, hiY, 9, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(56, 224, 200, 0.25)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(hiX, hiY, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#ccfbf1";
  ctx.fill();

  // 5. 좌측 하단 카드 (모던 코드 / 파이프라인 뷰)
  const c2 = { x: 88, y: 326, w: 584, h: 196 };
  drawCard(c2.x, c2.y, c2.w, c2.h, "posture_pipeline.ts", "UTF-8 · TS");

  const codeRows: Array<Array<{ w: number; color: string }>> = [
    [
      { w: 54, color: "#c084fc" },
      { w: 112, color: "#38e0c8" },
      { w: 86, color: "#94a3b8" },
      { w: 62, color: "#38bdf8" },
    ],
    [
      { w: 22, color: "transparent" },
      { w: 46, color: "#c084fc" },
      { w: 88, color: "#e2e8f0" },
      { w: 140, color: "#38bdf8" },
      { w: 54, color: "#fbbf24" },
    ],
    [
      { w: 22, color: "transparent" },
      { w: 72, color: "#38e0c8" },
      { w: 116, color: "#cbd5e1" },
      { w: 78, color: "#64748b" },
    ],
    [
      { w: 44, color: "transparent" },
      { w: 58, color: "#c084fc" },
      { w: 94, color: "#38bdf8" },
      { w: 124, color: "#38e0c8" },
    ],
    [
      { w: 44, color: "transparent" },
      { w: 104, color: "#e2e8f0" },
      { w: 68, color: "#fbbf24" },
      { w: 96, color: "#94a3b8" },
    ],
    [
      { w: 22, color: "transparent" },
      { w: 64, color: "#c084fc" },
      { w: 132, color: "#38e0c8" },
      { w: 48, color: "#38bdf8" },
    ],
    [
      { w: 84, color: "#64748b" },
      { w: 120, color: "#94a3b8" },
    ],
  ];
  codeRows.forEach((tokens, r) => {
    const ry = c2.y + 52 + r * 20;
    ctx.fillStyle = "rgba(100, 116, 139, 0.5)";
    ctx.font = "500 11px ui-monospace, monospace";
    ctx.fillText(String(r + 1).padStart(2, "0"), c2.x + 18, ry + 8);
    let cx = c2.x + 48;
    for (const tk of tokens) {
      if (tk.color !== "transparent") {
        rrect(cx, ry, tk.w, 8, 4);
        ctx.fillStyle = tk.color;
        ctx.globalAlpha = 0.82;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      cx += tk.w + 10;
    }
    if (r === 5) {
      rrect(cx, ry - 1, 3, 11, 1.5);
      ctx.fillStyle = "#38e0c8";
      ctx.fill();
    }
  });

  // 6. 우측 상단 카드 (원형 프로그레스 링 + KPI 바)
  const c3 = { x: 690, y: 64, w: 312, h: 244 };
  drawCard(c3.x, c3.y, c3.w, c3.h, "POSTURE SCORE", "P0 · OPTIMAL");

  const ringX = c3.x + 92;
  const ringY = c3.y + 138;
  const ringR = 54;
  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 11;
  ctx.stroke();

  const ringGrad = ctx.createLinearGradient(ringX - ringR, ringY - ringR, ringX + ringR, ringY + ringR);
  ringGrad.addColorStop(0, "#38e0c8");
  ringGrad.addColorStop(1, "#38bdf8");
  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.94);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 11;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.lineCap = "butt";

  ctx.fillStyle = "#f1f5f9";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("94%", ringX, ringY + 8);
  ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
  ctx.font = "500 10px ui-monospace, monospace";
  ctx.fillText("ALIGNED", ringX, ringY + 25);
  ctx.textAlign = "left";

  // 우측 미니 지표 3줄
  const metrics = [
    { label: "L/R BAL", pct: 0.92, color: "#38e0c8" },
    { label: "F/B BAL", pct: 0.84, color: "#38bdf8" },
    { label: "STABLE", pct: 0.96, color: "#34d399" },
  ];
  metrics.forEach((m, i) => {
    const mx = c3.x + 174;
    const my = c3.y + 88 + i * 44;
    ctx.fillStyle = "rgba(148, 163, 184, 0.78)";
    ctx.font = "600 10px ui-monospace, monospace";
    ctx.fillText(m.label, mx, my);
    rrect(mx, my + 8, 114, 7, 3.5);
    ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
    ctx.fill();
    rrect(mx, my + 8, 114 * m.pct, 7, 3.5);
    ctx.fillStyle = m.color;
    ctx.fill();
  });

  // 7. 우측 하단 카드 (채널 스펙트럼 바 차트)
  const c4 = { x: 690, y: 326, w: 312, h: 196 };
  drawCard(c4.x, c4.y, c4.w, c4.h, "SENSOR SPECTRUM", "13 CH");

  const bars = [0.35, 0.58, 0.78, 0.64, 0.9, 0.82, 0.52, 0.72, 0.86, 0.6, 0.44];
  const barBaseY = c4.y + c4.h - 24;
  const barMaxH = 114;
  bars.forEach((v, i) => {
    const bx = c4.x + 22 + i * 25;
    const bh = barMaxH * v;
    const by = barBaseY - bh;
    const bGrad = ctx.createLinearGradient(bx, by, bx, barBaseY);
    bGrad.addColorStop(0, "#38e0c8");
    bGrad.addColorStop(1, "rgba(56, 189, 248, 0.28)");
    rrect(bx, by, 14, bh, 5);
    ctx.fillStyle = bGrad;
    ctx.fill();
  });

  // 8. 하단 플로팅 독(Dock)
  const dockW = 248;
  const dockX = 66 + (W - 66 - dockW) / 2;
  const dockY = H - 52;
  rrect(dockX, dockY, dockW, 38, 14);
  ctx.fillStyle = "rgba(18, 28, 40, 0.88)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 210, 224, 0.2)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const dockColors = ["#38e0c8", "#38bdf8", "#818cf8", "#34d399", "#f472b6"];
  dockColors.forEach((col, i) => {
    const ix = dockX + 24 + i * 44;
    const iy = dockY + 8;
    rrect(ix, iy, 22, 22, 6);
    ctx.fillStyle = col;
    ctx.globalAlpha = i === 0 ? 0.92 : 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (i === 0) {
      ctx.beginPath();
      ctx.arc(ix + 11, dockY + 34, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#5eead4";
      ctx.fill();
    }
  });

  // 9. 미세한 유리 대각선 광택(sheen) & 내부 테두리 하이라이트
  const sheen = ctx.createLinearGradient(0, 0, W * 0.72, H * 0.85);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.06)");
  sheen.addColorStop(0.42, "rgba(255, 255, 255, 0.015)");
  sheen.addColorStop(0.43, "rgba(255, 255, 255, 0)");
  sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(148, 230, 240, 0.16)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function buildMonitor(mats: DeskMaterials): THREE.Group {
  const monitor = new THREE.Group();
  monitor.name = "monitor";
  // 비치게 할 재질은 책상의 다른 부품과 나눠 쓰지 않는다(투명도를 따로 바꾼다)
  const shell = new THREE.MeshStandardMaterial({ color: 0x161a20, metalness: 0.55, roughness: 0.38, transparent: true });
  const accent = new THREE.MeshStandardMaterial({
    color: 0x103438,
    emissive: 0x38e0c8,
    emissiveIntensity: 0.7,
    roughness: 0.35,
    transparent: true,
  });
  const screenTex = createMonitorScreenTexture();
  const screen = new THREE.MeshStandardMaterial({
    color: screenTex ? 0xffffff : 0x0c1418,
    map: screenTex,
    emissive: screenTex ? 0xffffff : 0x2f8fa8,
    emissiveMap: screenTex,
    emissiveIntensity: screenTex ? 0.78 : 0.35,
    roughness: 0.22,
    metalness: 0.05,
    transparent: true,
  });
  const centerY = DESK.top + MONITOR.lift + MONITOR.h / 2;
  const panel = new THREE.Mesh(new RoundedBoxGeometry(MONITOR.w, MONITOR.h, MONITOR.t, 3, 0.006), shell);
  panel.position.set(0, centerY, MONITOR.z);

  // 얇은 베젤 + 살짝 두꺼운 하단 턱, 하단 중앙 미세 전원 LED
  const faceW = MONITOR.w - 0.014;
  const faceH = MONITOR.h - 0.02;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(faceW, faceH), screen);
  face.position.set(0, centerY + 0.003, MONITOR.z - MONITOR.t / 2 - 0.0008);
  face.rotation.y = Math.PI; // 화면은 사람 쪽을 본다

  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.0022), accent);
  led.position.set(0, centerY - MONITOR.h / 2 + 0.0055, MONITOR.z - MONITOR.t / 2 - 0.0009);
  led.rotation.y = Math.PI;

  // 뒷면 디자인 포인트: 기본 시점에서 보이는 얇은 청록 라이트 스트립
  const rearStrip = new THREE.Mesh(new RoundedBoxGeometry(MONITOR.w * 0.52, 0.004, 0.003, 2, 0.0012), accent);
  rearStrip.position.set(0, centerY + MONITOR.h * 0.2, MONITOR.z + MONITOR.t / 2 + 0.001);

  const neck = new THREE.Mesh(new RoundedBoxGeometry(0.034, MONITOR.lift + MONITOR.h * 0.45, 0.018, 2, 0.005), shell);
  neck.position.set(0, DESK.top + (MONITOR.lift + MONITOR.h * 0.45) / 2, MONITOR.z + 0.022);
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.01, 0.13, 2, 0.004), mats.frame);
  base.position.set(0, DESK.top + 0.005, MONITOR.z + 0.01);
  for (const m of [panel, neck, base]) m.castShadow = m.receiveShadow = true;
  monitor.add(panel, face, led, rearStrip, neck, base);
  monitor.renderOrder = 3;
  monitor.userData.fade = [shell, screen, accent];
  monitor.userData.solid = [panel, neck];
  monitor.userData.textures = screenTex ? [screenTex] : [];
  return monitor;
}

/** 책상(모니터 화면 텍스처 등)이 만든 GPU 자원을 정리한다 */
export function disposeDesk(desk: THREE.Group): void {
  const monitor = desk.getObjectByName("monitor");
  const textures = monitor?.userData.textures as THREE.Texture[] | undefined;
  if (textures) {
    for (const tex of textures) tex.dispose();
    monitor!.userData.textures = [];
  }
}

/**
 * 매 프레임 부른다. 카메라가 아바타의 정면(+z 쪽 한가운데)에 가까우면 모니터를 비치게 해서 아바타가 가려지지 않게 한다.
 * 기본·측면·위 시점에서는 모니터가 아바타를 가리지 않으므로 불투명하다.
 */
export function updateDesk(desk: THREE.Group, camera: THREE.Camera): void {
  const monitor = desk.getObjectByName("monitor");
  if (!monitor) return;
  const { x, z } = camera.position;
  const angle = Math.abs(Math.atan2(x, z)); // 0이면 정면
  const k = Math.min(1, Math.max(0, (angle - FADE_FROM) / (FADE_TO - FADE_FROM)));
  const opacity = FADE_MIN_OPACITY + (1 - FADE_MIN_OPACITY) * k * k * (3 - 2 * k);
  if (monitor.userData.opacity === opacity) return;
  monitor.userData.opacity = opacity;
  const see = opacity < 0.98;
  for (const m of monitor.userData.fade as THREE.MeshStandardMaterial[]) {
    m.opacity = opacity;
    m.depthWrite = !see;
  }
  // 비칠 때는 그림자도 옅어 보이도록 드리우지 않는다
  for (const m of monitor.userData.solid as THREE.Mesh[]) m.castShadow = !see;
}
