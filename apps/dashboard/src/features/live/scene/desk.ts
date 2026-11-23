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
 * 상판 위에는 낮은 물건(키보드, 컵)만 둔다. 모니터처럼 높은 물건은 정면에서 아바타를 가려서 두지 않는다.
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
  return desk;
}
