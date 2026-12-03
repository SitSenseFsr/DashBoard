"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { heatRgb } from "@/lib/heatColor";

/** 값 1이 이 높이(좌판 한 변 = 1). 두 그림이 같은 눈금을 쓰도록 고정한다 */
const HEIGHT_SCALE = 0.45;
/** x, y, z 눈금(0~1) */
const TICKS = [0, 0.25, 0.5, 0.75, 1];
const AXIS_COLOR = { x: "#f87171", y: "#4ade80", z: "#60a5fa" } as const;
/** lab: 실험 페이지(남색), card: 대시보드 카드 배경에 맞춘 색 */
const TONES = {
  lab: {
    background: 0x0f172a,
    pane: 0x131c31,
    grid: 0x334155,
    labelTicks: TICKS,
  },
  // 좁은 카드에서는 숫자가 겹치지 않게 0, 0.5, 1만 적는다
  card: {
    background: 0x16191c,
    pane: 0x1c2024,
    grid: 0x30353b,
    labelTicks: [0, 0.5, 1],
  },
} as const;
export type SurfaceTone = keyof typeof TONES;

/** 센서 하나의 잰 값. x, y는 0~1(x는 왼쪽 → 오른쪽, y는 앞 → 뒤), v는 norm(0~1) */
export interface SamplePoint {
  x: number;
  y: number;
  v: number;
}

interface Props {
  /** n×n 값(0~1), [py * n + px], py = 0이 앞. 칸 중심 (gx + 0.5) / n에서 잰 값이다 */
  field: Float32Array;
  n: number;
  label: string;
  /** 곡면 위에 점과 수직선으로 찍을 센서 값 */
  points?: readonly SamplePoint[];
  tone?: SurfaceTone;
}

/** 그래프 좌표(x, y, z: 모두 0~1)를 장면 좌표로. 음각이므로 z = 0이 좌판 윗면(HEIGHT_SCALE), 압력이 클수록 아래(0)로 파인다 */
const at = (x: number, y: number, z: number) =>
  new THREE.Vector3(x - 0.5, (1 - z) * HEIGHT_SCALE, y - 0.5);

function text(content: string, className: string, pos: THREE.Vector3) {
  const div = document.createElement("div");
  div.textContent = content;
  div.className = className;
  const obj = new CSS2DObject(div);
  obj.position.copy(pos);
  return obj;
}

function lines(points: THREE.Vector3[], color: THREE.ColorRepresentation) {
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color }),
  );
}

/** 바닥과 뒤쪽 두 벽의 격자, 색 있는 x·y·z 축, 눈금 숫자와 축 이름 */
function buildAxes(tone: SurfaceTone): THREE.Group {
  const { pane: paneColor, grid: gridColor, labelTicks } = TONES[tone];
  // 좁은 카드에서는 축 이름을 글자 하나로 줄이고, 뜻은 그래프 밖에 적는다
  const short = tone === "card";
  const g = new THREE.Group();
  const top = 1;

  // 벽면: 바닥(z = 0), 앞 벽(y = 0), 왼쪽 벽(x = 0)
  const pane = new THREE.MeshBasicMaterial({
    color: paneColor,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), pane);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(1, HEIGHT_SCALE), pane);
  front.position.set(0, HEIGHT_SCALE / 2, -0.5);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(1, HEIGHT_SCALE), pane);
  left.rotation.y = Math.PI / 2;
  left.position.set(-0.5, HEIGHT_SCALE / 2, 0);
  g.add(floor, front, left);

  const grid: THREE.Vector3[] = [];
  for (const t of TICKS) {
    grid.push(at(t, 0, top), at(t, 1, top)); // 바닥(z = 1): x 눈금
    grid.push(at(0, t, top), at(1, t, top)); // 바닥(z = 1): y 눈금
    grid.push(at(t, 0, 0), at(t, 0, top)); // 앞 벽: x 눈금
    grid.push(at(0, 0, t), at(1, 0, t)); // 앞 벽: z 눈금
    grid.push(at(0, t, 0), at(0, t, top)); // 왼쪽 벽: y 눈금
    grid.push(at(0, 0, t), at(0, 1, t)); // 왼쪽 벽: z 눈금
  }
  g.add(lines(grid, gridColor));

  // 축은 카메라 쪽 아래 모서리에 둔다(위에서 내려다볼 때 숫자가 음각 곡면에 가리지 않게)
  g.add(lines([at(0, 1, top), at(1, 1, top)], AXIS_COLOR.x));
  g.add(lines([at(1, 0, top), at(1, 1, top)], AXIS_COLOR.y));
  g.add(lines([at(0, 1, 0), at(0, 1, top)], AXIS_COLOR.z));

  const tick = "text-[10px] tabular-nums text-slate-400";
  const pad = 0.07;
  for (const t of labelTicks) {
    const s = String(t);
    g.add(text(s, tick, at(t, 1 + pad, top)));
    g.add(text(s, tick, at(1 + pad, t, top)));
    g.add(text(s, tick, at(-pad, 1 + pad / 2, t)));
  }
  const title = "text-[12px] font-serif italic whitespace-nowrap";
  const x = text(short ? "x" : "x  좌 → 우", title, at(0.5, 1 + pad * 2.4, top));
  const y = text(
    short ? "y" : "y  앞 → 뒤",
    title,
    at(1 + pad * (short ? 2.6 : 4.2), 0.5, top),
  );
  const z = text(short ? "z" : "z  압력", title, at(-pad, 1 + pad / 2, -0.18));
  x.element.style.color = AXIS_COLOR.x;
  y.element.style.color = AXIS_COLOR.y;
  z.element.style.color = AXIS_COLOR.z;
  g.add(x, y, z);
  return g;
}

/** 칸 중심 (gx + 0.5) / n에 꼭짓점이 오도록 한 변이 (n - 1) / n인 평면 */
function gridPlane(n: number): THREE.PlaneGeometry {
  const size = (n - 1) / n;
  const geo = new THREE.PlaneGeometry(size, size, n - 1, n - 1);
  geo.rotateX(-Math.PI / 2); // 위쪽 줄(앞)이 z = -0.5 쪽으로 간다
  return geo;
}

interface SceneParts {
  surface: THREE.Mesh;
  wire: THREE.LineSegments;
  samples: THREE.Group;
  dot: THREE.SphereGeometry;
  dotMaterial: THREE.MeshBasicMaterial;
  stemMaterial: THREE.LineBasicMaterial;
}

/**
 * 압력 격자를 높이로 세운 3D 곡면을 수학 그래프처럼 그린다.
 * 바닥·벽 격자와 x·y·z 축 눈금, 곡면 격자선, 바닥에 비친 등고 색, 센서 값 점을 함께 보인다.
 * 카메라는 앉은 사람의 뒤쪽에 있어 화면 왼쪽이 사람의 왼쪽이다.
 */
export function HeightField3D({
  field,
  n,
  label,
  points,
  tone = "lab",
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const parts = useRef<SceneParts | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer();
    Object.assign(labels.domElement.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
    });
    el.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(TONES[tone].background);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
    camera.position.set(0.55, 1.15, 1.75);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0.03, 0.2, 0.03);
    controls.enableDamping = true;

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-1.2, 1.8, 0.8);
    scene.add(sun);
    scene.add(buildAxes(tone));

    const geometry = gridPlane(n);
    const color = new THREE.BufferAttribute(new Float32Array(n * n * 3), 3);
    geometry.setAttribute("color", color);
    const surface = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.6,
        side: THREE.DoubleSide,
        // 격자선이 곡면에 묻히지 않게 곡면을 조금 뒤로 민다
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    scene.add(surface);

    // 바닥에 비친 같은 색(등고 지도처럼 위에서 본 분포)
    const shadowGeo = gridPlane(n);
    shadowGeo.setAttribute("color", color);
    const shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    shadow.position.y = -0.001;
    scene.add(shadow);

    const wire = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(n * (n - 1) * 2 * 2 * 3), 3),
      ),
      new THREE.LineBasicMaterial({
        color: 0x0b1220,
        transparent: true,
        opacity: 0.45,
      }),
    );
    scene.add(wire);

    const samples = new THREE.Group();
    scene.add(samples);
    parts.current = {
      surface,
      wire,
      samples,
      dot: new THREE.SphereGeometry(0.012, 12, 8),
      dotMaterial: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      stemMaterial: new THREE.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
      }),
    };

    const resize = () => {
      const w = el.clientWidth;
      const h = Math.max(260, Math.round(w * 0.78));
      renderer.setSize(w, h);
      labels.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);

    let frame = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      labels.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) m.dispose();
        }
      });
      parts.current?.dot.dispose();
      parts.current?.dotMaterial.dispose();
      parts.current?.stemMaterial.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // 보기를 여러 번 바꿔도 WebGL 컨텍스트가 쌓이지 않게 바로 돌려준다
      renderer.domElement.remove();
      labels.domElement.remove();
      parts.current = null;
    };
  }, [n, tone]);

  useEffect(() => {
    const p = parts.current;
    if (!p) return;
    const pos = p.surface.geometry.getAttribute("position");
    const col = p.surface.geometry.getAttribute("color");
    const c = new THREE.Color();
    for (let i = 0; i < n * n; i++) {
      const v = Math.min(1, Math.max(0, field[i]));
      pos.setY(i, (1 - v) * HEIGHT_SCALE);
      const [r, g, b] = heatRgb(v);
      c.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    p.surface.geometry.computeVertexNormals();

    // 곡면 격자선: 가로줄과 세로줄을 꼭짓점끼리 잇는다
    const w = p.wire.geometry.getAttribute("position");
    let k = 0;
    const put = (i: number) => {
      w.setXYZ(k++, pos.getX(i), pos.getY(i), pos.getZ(i));
    };
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n - 1; b++) {
        put(a * n + b);
        put(a * n + b + 1);
        put(b * n + a);
        put((b + 1) * n + a);
      }
    }
    w.needsUpdate = true;
  }, [field, n]);

  useEffect(() => {
    const p = parts.current;
    if (!p) return;
    for (const child of [...p.samples.children]) {
      p.samples.remove(child);
      if (child instanceof THREE.LineSegments) child.geometry.dispose();
    }
    if (!points?.length) return;
    const stems: THREE.Vector3[] = [];
    for (const s of points) {
      const v = Math.min(1, Math.max(0, s.v));
      const dot = new THREE.Mesh(p.dot, p.dotMaterial);
      dot.position.copy(at(s.x, s.y, v));
      p.samples.add(dot);
      stems.push(at(s.x, s.y, 0), at(s.x, s.y, v));
    }
    p.samples.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(stems),
        p.stemMaterial,
      ),
    );
  }, [points]);

  return (
    <div
      ref={host}
      role="img"
      aria-label={label}
      className="relative w-full overflow-hidden rounded-[12px]"
    />
  );
}
