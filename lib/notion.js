// 노션 API를 부르는 공용 코드. 연결 키는 Vercel 환경변수에만 있어요.
//   NOTION_TOKEN   : Notion 통합 시크릿
//   SESSIONS_DB    : 세미나 회차 데이터베이스 ID
//   APPLICANTS_DB  : 세미나 신청자 데이터베이스 ID
//   (선택) UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN : 동시 신청 잠금

const NOTION_VERSION = '2022-06-28';
const TZ = 'Asia/Seoul';
const LAST_CALL_SEATS = 3; // 남은 자리가 이 수 이하이면 '마감 임박'

function env(k) {
  const v = process.env[k];
  if (!v) throw new Error(`환경변수 ${k} 이(가) 비어 있어요.`);
  return v;
}

async function notion(path, method = 'GET', body) {
  for (let i = 0; i < 3; i++) {
    const res = await fetch('https://api.notion.com/v1' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + env('NOTION_TOKEN'),
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 429) { await sleep(800 * (i + 1)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`Notion ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  }
  throw new Error('Notion 요청이 너무 많아요.');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function queryAll(dbId, filter, sorts) {
  let out = [], cursor;
  do {
    const body = { page_size: 100 };
    if (filter) body.filter = filter;
    if (sorts) body.sorts = sorts;
    if (cursor) body.start_cursor = cursor;
    const r = await notion(`/databases/${dbId}/query`, 'POST', body);
    out = out.concat(r.results);
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return out;
}

const text = p => (p ? (p.title || p.rich_text || []).map(t => t.plain_text).join('') : '');
const withTz = s => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T19:30:00+09:00' : s);
const todaySeoul = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

// 취소가 아닌 신청자. 신청 순서(생성 시각 → id)로 정렬해서 모든 요청이 같은 순서를 봐요.
async function activeApplicants(sessionId) {
  const list = await queryAll(env('APPLICANTS_DB'), {
    and: [
      { property: '회차', relation: { contains: sessionId } },
      { property: '상태', select: { does_not_equal: '취소' } }
    ]
  });
  return list.sort((a, b) => (a.created_time < b.created_time ? -1 : a.created_time > b.created_time ? 1 : a.id < b.id ? -1 : 1));
}

async function loadSessions() {
  const pages = await queryAll(env('SESSIONS_DB'), {
    and: [
      { property: '공개', checkbox: { equals: true } },
      { property: '날짜', date: { on_or_after: todaySeoul() } }
    ]
  }, [{ property: '날짜', direction: 'ascending' }]);

  const out = [];
  for (const pg of pages) {
    const pr = pg.properties, d = pr['날짜'] && pr['날짜'].date;
    if (!d) continue;
    out.push({
      id: pg.id,
      start: withTz(d.start),
      end: d.end ? withTz(d.end) : null,
      title: text(pr['주제']),
      desc: text(pr['소개']),
      capacity: (pr['정원'] && pr['정원'].number) || 10,
      count: (await activeApplicants(pg.id)).length
    });
  }
  return out;
}

// 지난 세미나: 공개된 회차 중 날짜가 오늘 이전인 것 (최근 순). 신청은 안 받고 목록만 보여줘요.
async function loadPast() {
  const pages = await queryAll(env('SESSIONS_DB'), {
    and: [
      { property: '공개', checkbox: { equals: true } },
      { property: '날짜', date: { before: todaySeoul() } }
    ]
  }, [{ property: '날짜', direction: 'descending' }]);
  return pages.map(pg => {
    const pr = pg.properties, d = pr['날짜'] && pr['날짜'].date;
    return d ? { id: pg.id, start: withTz(d.start), end: d.end ? withTz(d.end) : null, title: text(pr['주제']), desc: text(pr['소개']), status: 'past' } : null;
  }).filter(Boolean);
}

// 페이지로 보내는 목록: 인원 숫자는 빼고 상태만 담아요.
function publicList(sessions) {
  return sessions.map(s => {
    const left = Math.max(0, s.capacity - s.count);
    const status = left === 0 ? 'full' : left <= LAST_CALL_SEATS ? 'last' : 'open';
    return { id: s.id, start: s.start, end: s.end, title: s.title, desc: s.desc, status };
  });
}

async function createApplicant(f) {
  const rt = s => ({ rich_text: s ? [{ text: { content: s } }] : [] });
  const props = {
    '이름': { title: [{ text: { content: f.name } }] },
    '회차': { relation: [{ id: f.sessionId }] },
    '회사명': rt(f.company),
    '직책': rt(f.title),
    '연락처': { phone_number: f.phone },
    '미리 나누고 싶은 고민': rt(f.note),
    '개인정보 동의': { checkbox: true },
    '상태': { select: { name: '신청완료' } }
  };
  if (f.email) props['이메일'] = { email: f.email };
  return notion('/pages', 'POST', { parent: { database_id: env('APPLICANTS_DB') }, properties: props });
}

const trashPage = id => notion(`/pages/${id}`, 'PATCH', { archived: true });

// ---- 선택: Upstash Redis 잠금 (환경변수가 있으면 사용) ----
async function redis(cmd) {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(cmd) });
  return (await res.json()).result;
}
async function withLock(key, fn) {
  const id = Math.random().toString(36).slice(2);
  const has = !!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL);
  if (has) {
    let got = false;
    for (let i = 0; i < 40 && !got; i++) {
      got = (await redis(['SET', key, id, 'NX', 'PX', '15000'])) === 'OK';
      if (!got) await sleep(250);
    }
    if (!got) return { ok: false, reason: 'busy', message: '신청이 몰리고 있어요. 잠시 후 다시 눌러주세요.' };
  }
  try { return await fn(); }
  finally { if (has) { const cur = await redis(['GET', key]); if (cur === id) await redis(['DEL', key]); } }
}

module.exports = { loadSessions, loadPast, publicList, activeApplicants, createApplicant, trashPage, withLock, sleep };
