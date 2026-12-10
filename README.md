# 위민 HR 이브닝 세미나 신청 페이지 (Vercel)

신청 페이지는 Vercel에 올리고, 회차와 신청자는 Notion **위민 HR 세미나** 페이지의 두 표에서 읽고 써요. Notion 연결 키는 Vercel 환경변수에만 들어가서 페이지에는 드러나지 않아요.

```
public/index.html   신청 페이지
api/sessions.js     회차 목록 + 상태(모집 중/마감 임박/마감). 인원 숫자는 보내지 않아요.
api/apply.js        신청 저장. 정원이 찼으면 저장하지 않아요.
lib/notion.js       Notion 연결 공용 코드 (마감 임박 기준: LAST_CALL_SEATS = 3)
```

## 1. Notion 연결 키 만들기
1. https://www.notion.so/profile/integrations → **새 API 통합** (이름: 위민 세미나 신청, 유형: 내부).
2. **내부 통합 시크릿**(`ntn_...`)을 복사해 둬요.
3. Notion **위민 HR 세미나** 페이지 → 오른쪽 위 `•••` → **연결** → "위민 세미나 신청" 추가.

## 2. GitHub에 올리기
1. GitHub에서 **New repository** → 이름 `wemean-seminar` → **Private** → Create.
2. 새 저장소 화면의 **uploading an existing file** 클릭 → 이 폴더 안의 `api`, `lib`, `public` 폴더와 `package.json`, `vercel.json`을 끌어다 놓고 **Commit changes**.

## 3. Vercel에 배포
1. Vercel → **Add New → Project** → `wemean-seminar` 가져오기(Import).
2. Framework Preset은 **Other** 그대로.
3. **Environment Variables**에 3개 추가:
   - `NOTION_TOKEN` = 1번에서 복사한 시크릿
   - `SESSIONS_DB` = `4328725274d2818fb2b2d53db952e2a1`
   - `APPLICANTS_DB` = `4328725274d28132bc7ed76d4ec9ea46`
4. **Deploy**. 끝나면 나오는 `https://….vercel.app` 주소가 신청 페이지예요.
5. 회사 도메인을 쓰려면 프로젝트 **Settings → Domains**에서 `seminar.회사도메인` 같은 주소를 추가해요.

## 4. 확인
1. 주소를 열면 Notion 회차 표의 일정이 보여야 해요. "일정을 불러오지 못했어요"가 뜨면 Vercel 프로젝트 → **Logs**에서 오류 문구를 확인해 주세요. 대부분 환경변수 오타이거나 1-3번 연결이 빠진 경우예요.
2. 본인 이름으로 한 번 신청 → Notion 신청자 표에 들어왔는지 확인 → 상태를 **취소**로 바꿔 두기.

## 정원 초과는 어떻게 막나요
신청 버튼을 누르면 서버가 인원을 다시 세고, 자리가 있을 때만 저장해요. 마지막 자리에 두 사람이 동시에 눌러도 저장 직후 신청 순서를 한 번 더 확인해서, 정원 밖으로 밀린 신청은 바로 지우고 "마감되었어요"를 보여줘요.

더 확실하게 하고 싶으면 Vercel 프로젝트 → **Storage → Upstash (Redis)** 를 무료로 연결하고 다시 배포하세요. 그러면 회차별로 한 번에 한 명씩만 처리해요. 연결하지 않아도 동작해요.

## 평소 운영 (Notion에서만)
- **회차 추가**: 회차 표에 한 줄 → 주제, 날짜(시간 포함), 정원(비우면 10), 소개 → **공개** 체크.
- **수정·숨기기**: 표에서 고치거나 공개 체크 해제. 지난 회차는 자동으로 빠져요.
- **취소 처리**: 신청자 상태를 **취소**로 바꾸면 자리가 다시 열려요.
- **정원 늘리기**: 정원 숫자만 바꾸면 마감이 풀려요.
- 같은 연락처로 같은 회차에 두 번 신청하면 막혀요.
- 페이지에 반영되기까지 최대 10초쯤 걸릴 수 있어요.

페이지 문구나 디자인을 바꿀 때는 GitHub에서 `public/index.html`을 고치면 Vercel이 자동으로 다시 배포해요.
