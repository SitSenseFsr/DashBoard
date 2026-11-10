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

- three.js 예제 모델 Xbot(Mixamo 리그). 사용 조건은 이슈 #38에서 확인 중이다.
