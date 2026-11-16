"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { heatRgb } from "@/lib/heatColor";

/** 값 1이 이 높이(좌판 한 변 = 1). 두 그림이 같은 눈금을 쓰도록 고정한다 */
const HEIGHT_SCALE = 0.45;

interface Props {
  /** n×n 값(0~1), [py * n + px], py = 0이 앞 */
  field: Float32Array;
  n: number;
  label: string;
}

/** 압력 격자를 높이로 세운 3D 곡면. 카메라는 앉은 사람의 뒤쪽에 있어 화면 왼쪽이 사람의 왼쪽이다 */
export function HeightField3D({ field, n, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mesh = useRef<THREE.Mesh | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
    camera.position.set(0, 0.95, 1.45);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.1, 0);
    controls.enableDamping = true;

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-1, 2, 1);
    scene.add(sun);
    const base = new THREE.GridHelper(1, 4, 0x475569, 0x334155);
    scene.add(base);

    const geometry = new THREE.PlaneGeometry(1, 1, n - 1, n - 1);
    geometry.rotateX(-Math.PI / 2); // 위쪽 줄(앞)이 z = -0.5로 간다
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(n * n * 3), 3),
    );
    const m = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    );
    scene.add(m);
    mesh.current = m;

    const resize = () => {
      const w = el.clientWidth;
      const h = Math.max(240, Math.round(w * 0.7));
      renderer.setSize(w, h);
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
      frame = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      geometry.dispose();
      m.material.dispose();
      base.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      mesh.current = null;
    };
  }, [n]);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const pos = m.geometry.getAttribute("position");
    const col = m.geometry.getAttribute("color");
    const c = new THREE.Color();
    for (let i = 0; i < n * n; i++) {
      const v = Math.min(1, Math.max(0, field[i]));
      pos.setY(i, v * HEIGHT_SCALE);
      const [r, g, b] = heatRgb(v);
      c.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }, [field, n]);

  return (
    <div
      ref={host}
      role="img"
      aria-label={label}
      className="w-full overflow-hidden rounded-[12px]"
    />
  );
}
