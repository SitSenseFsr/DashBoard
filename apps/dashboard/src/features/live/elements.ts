/**
 * 원소 기호 → 화면에 보일 이름. 영어 원소 이름을 한글로 적는다(카본, 티타늄, 네오디뮴처럼 제품 이름으로 익숙한 소리).
 * 서버 모델 폴더 이름은 `<원소 기호>-v<버전>`(예: Nd-v3, Nd-v3.1)이고, 원소 하나가 머신러닝 알고리즘 하나다.
 * 같은 알고리즘을 데이터나 입력만 바꿔 다시 학습하면 버전만 올린다. 화면에는 "네오디뮴 3.0"처럼 보인다. 폴더 이름은 서버 규칙상 영문·숫자·-만 쓸 수 있다.
 */
export const ELEMENT_NAMES: Readonly<Record<string, string>> = {
  H: "하이드로젠", He: "헬륨", Li: "리튬", B: "보론", C: "카본", N: "나이트로젠", O: "옥시젠", F: "플루오린", Ne: "네온",
  Na: "소듐", Mg: "마그네슘", Al: "알루미늄", Si: "실리콘", P: "포스포러스", S: "설퍼", Ar: "아르곤", K: "포타슘", Ca: "칼슘",
  Ti: "티타늄", V: "바나듐", Cr: "크롬", Mn: "망간", Fe: "아이언", Co: "코발트", Ni: "니켈", Cu: "코퍼", Zn: "징크",
  Ga: "갈륨", Ge: "게르마늄", Se: "셀레늄", Kr: "크립톤", Zr: "지르코늄", Nb: "나이오븀", Mo: "몰리브덴", Pd: "팔라듐",
  Ag: "실버", Sn: "틴", Xe: "제논", Cs: "세슘", Nd: "네오디뮴", Hf: "하프늄", W: "텅스텐", Os: "오스뮴", Ir: "이리듐",
  Pt: "플래티넘", Au: "골드", Hg: "머큐리", Rn: "라돈", Ra: "라듐", U: "우라늄", Pu: "플루토늄",
};

/** 서버 모델 이름(meta.json `model`) → 알고리즘 이름 */
export const ALGORITHM_NAMES: Readonly<Record<string, string>> = {
  random_forest: "Random Forest",
  svm: "SVM",
  knn: "KNN",
  logistic_regression: "Logistic Regression",
  decision_tree: "Decision Tree",
  cnn: "CNN · 히트맵",
};

export interface ModelName {
  /** 원소 기호(예: Nd). 원소 이름 규칙을 따르지 않는 폴더면 폴더 이름 그대로 */
  family: string;
  /** 화면 이름(예: 네오디뮴) */
  label: string;
  /** 화면에 보일 버전("3.0", "3.1"). 폴더 이름에 버전이 없으면 null */
  version: string | null;
  /** 버전 정렬용 숫자(3.1 → 3001). 버전이 없으면 0 */
  rank: number;
}

/**
 * 모델 폴더 이름 → 이름과 버전. `Nd-v3` → 네오디뮴 3.0, `Nd-v3.1`·`Nd-3.1` → 네오디뮴 3.1.
 * 원소 기호만 있어도(`Nd`) 된다.
 */
export function parseModelId(id: string): ModelName {
  const m = /^([A-Z][a-z]?)(?:-v?(\d+)(?:\.(\d+))?)?$/.exec(id);
  if (m && Object.hasOwn(ELEMENT_NAMES, m[1]!)) {
    const major = m[2] ? Number(m[2]) : null;
    const minor = m[3] ? Number(m[3]) : 0;
    return {
      family: m[1]!,
      label: ELEMENT_NAMES[m[1]!]!,
      version: major === null ? null : `${major}.${minor}`,
      rank: major === null ? 0 : major * 1000 + minor,
    };
  }
  return { family: id, label: id, version: null, rank: 0 };
}
