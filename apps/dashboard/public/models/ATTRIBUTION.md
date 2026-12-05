# 3D 모델 출처

## skeleton.glb — 해부학 골격

- 원본: BodyParts3D, © The Database Center for Life Science (DBCLS)
- 라이선스: [CC BY-SA 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en)
- OrganUI skeleton-3d(코드 MIT)가 BodyParts3D 3.0에서 242개 메시를 골라 약 27.7만 삼각형으로 단순화한 모델이 바탕이다.
- **변경 사항:** 우리 팀이 glTF-Transform으로 메시를 한 번 더 단순화했다. 삼각형 27.7만 개를 7.8만 개(약 28%)로 줄였다. 메시 242개와 이름, 위치는 그대로 두었다(#52). 버퍼를 base64로 담은 glTF(JSON)를 GLB 한 파일로 다시 묶었다.
- 출처 표기가 필수다. 대시보드 3D 뷰에서 "부위 부담 보기"를 켜면 왼쪽 아래에 출처를 보인다.
- 이 모델을 고쳐서 다시 배포하면 같은 라이선스(CC BY-SA 2.1 JP)를 따라야 한다.
- 원 저장소에 따르면 해부학 전문가 검토를 거치지 않은 모델이다.

## xbot.glb — 마네킹 아바타

- 원본: Mixamo(Adobe)의 X Bot 캐릭터. three.js r160 `examples/models/gltf/Xbot.glb`와 같은 파일이다(바이트 단위로 같음). 뼈 이름은 `mixamorig:*`다.
- three.js 저장소에는 이 파일의 라이선스 표기가 없다. 예제 HTML에 "model from mixamo.com"이라고만 적혀 있고, 최상위 MIT는 three.js 저자의 코드에 대한 것이다. 오래된 에셋의 라이선스 정보는 찾을 수 없다고 메인테이너가 밝혔다([mrdoob/three.js#23089](https://github.com/mrdoob/three.js/issues/23089), 2026-08-06).
- Adobe 약관([General Terms](https://www.adobe.com/legal/terms.html) 3.6 Content Files, 2025-10-03): 사용권은 개인적이고 양도할 수 없으며, 자기 제품(End Use)과 함께만 배포할 수 있고 "stand-alone basis"로는 배포할 수 없다. Mixamo FAQ도 원본 캐릭터·애니메이션 파일 배포만 금지하고, 상업·비상업 사용과 무표기는 허용한다고 안내한다.
- **결론:** 웹앱 안에서 아바타로 쓰는 것은 허용 범위로 보이지만, 공개 저장소에 원본 glb를 두면 누구나 단독으로 내려받을 수 있어 금지된 재배포에 가깝다. 저장소의 MIT는 이 파일에 적용되지 않는다. 저장소를 공개하기 전에 CC0 사람 모델(예: Quaternius Universal Base Characters, MakeHuman/MPFB 내보내기)로 바꾸고 git 히스토리에서도 지운다(이슈 #38).
