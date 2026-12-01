/**
 * 원소 기호 → 화면에 보일 이름. 영어 원소 이름을 한글로 적는다(카본, 티타늄, 텅스텐처럼 제품 이름으로 익숙한 소리).
 * 서버 모델 폴더 이름을 원소 기호로 짓고(예: W), 화면에는 이 이름(텅스텐)으로 보인다. 폴더 이름은 서버 규칙상 영문·숫자만 쓸 수 있다.
 */
export const ELEMENT_NAMES: Readonly<Record<string, string>> = {
  H: "하이드로젠", He: "헬륨", Li: "리튬", B: "보론", C: "카본", N: "나이트로젠", O: "옥시젠", F: "플루오린", Ne: "네온",
  Na: "소듐", Mg: "마그네슘", Al: "알루미늄", Si: "실리콘", P: "포스포러스", S: "설퍼", Ar: "아르곤", K: "포타슘", Ca: "칼슘",
  Ti: "티타늄", V: "바나듐", Cr: "크롬", Mn: "망간", Fe: "아이언", Co: "코발트", Ni: "니켈", Cu: "코퍼", Zn: "징크",
  Ga: "갈륨", Ge: "게르마늄", Se: "셀레늄", Kr: "크립톤", Zr: "지르코늄", Nb: "나이오븀", Mo: "몰리브덴", Pd: "팔라듐",
  Ag: "실버", Sn: "틴", Xe: "제논", Cs: "세슘", Nd: "네오디뮴", W: "텅스텐", Os: "오스뮴", Ir: "이리듐", Pt: "플래티넘",
  Au: "골드", Hg: "머큐리", Rn: "라돈", Ra: "라듐", U: "우라늄", Pu: "플루토늄",
};

/** 모델 id가 원소 기호 그대로면 그 기호, 아니면 null */
export function elementSymbol(id: string): string | null {
  return Object.hasOwn(ELEMENT_NAMES, id) ? id : null;
}
