/**
 * 원소 기호 → 한국어 이름(대한화학회 표기). 서버 모델 폴더 이름을 원소 기호로 짓고(예: Au),
 * 화면에는 한국어 이름(금)으로 보인다. 폴더 이름은 서버 규칙상 영문·숫자만 쓸 수 있다.
 */
export const ELEMENT_NAMES: Readonly<Record<string, string>> = {
  H: "수소", He: "헬륨", Li: "리튬", Be: "베릴륨", B: "붕소", C: "탄소", N: "질소", O: "산소", F: "플루오린", Ne: "네온",
  Na: "소듐", Mg: "마그네슘", Al: "알루미늄", Si: "규소", P: "인", S: "황", Cl: "염소", Ar: "아르곤", K: "포타슘", Ca: "칼슘",
  Sc: "스칸듐", Ti: "타이타늄", V: "바나듐", Cr: "크로뮴", Mn: "망가니즈", Fe: "철", Co: "코발트", Ni: "니켈", Cu: "구리", Zn: "아연",
  Ga: "갈륨", Ge: "저마늄", As: "비소", Se: "셀레늄", Br: "브로민", Kr: "크립톤", Rb: "루비듐", Sr: "스트론튬", Y: "이트륨", Zr: "지르코늄",
  Nb: "나이오븀", Mo: "몰리브데넘", Ru: "루테늄", Rh: "로듐", Pd: "팔라듐", Ag: "은", Cd: "카드뮴", In: "인듐", Sn: "주석", Sb: "안티모니",
  Te: "텔루륨", I: "아이오딘", Xe: "제논", Cs: "세슘", Ba: "바륨", W: "텅스텐", Ir: "이리듐", Pt: "백금", Au: "금", Hg: "수은",
  Pb: "납", Bi: "비스무트", Rn: "라돈", Ra: "라듐", U: "우라늄",
};

/** 모델 id가 원소 기호 그대로면 그 기호, 아니면 null */
export function elementSymbol(id: string): string | null {
  return Object.hasOwn(ELEMENT_NAMES, id) ? id : null;
}
