// POST /api/apply : 신청 저장. 정원이 차 있으면 저장하지 않아요.
const { loadSessions, publicList, activeApplicants, createApplicant, trashPage, withLock, sleep } = require('../lib/notion');

const clean = (s, n) => String(s || '').trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'POST만 받아요.' });

  const p = (typeof req.body === 'string' ? safeJson(req.body) : req.body) || {};
  if (p.website) return res.status(200).json({ ok: true }); // 스팸 봇용 숨은 칸
  const f = {
    sessionId: clean(p.sessionId, 64), name: clean(p.name, 30), title: clean(p.title, 40),
    company: clean(p.company, 60), phone: clean(p.phone, 13).replace(/[^\d-]/g, ''),
    email: clean(p.email, 80), note: clean(p.note, 500), agree: p.agree === true
  };
  if (!f.sessionId || !f.name || !f.title || !f.company || !f.phone || !f.agree)
    return res.status(200).json({ ok: false, reason: 'invalid', message: '필수 항목을 모두 채워주세요.' });
  if (!/^0\d{8,10}$/.test(f.phone.replace(/\D/g, '')))
    return res.status(200).json({ ok: false, reason: 'invalid', message: '전화번호 형식을 확인해 주세요.' });
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email))
    return res.status(200).json({ ok: false, reason: 'invalid', message: '이메일 형식을 확인해 주세요.' });

  try {
    const result = await withLock('seminar-lock:' + f.sessionId, async () => {
      const sessions = await loadSessions();
      const s = sessions.find(x => x.id === f.sessionId);
      if (!s) return { ok: false, reason: 'gone', message: '신청할 수 없는 회차예요. 새로고침해 주세요.', sessions: publicList(sessions) };

      const people = await activeApplicants(s.id);
      if (people.length >= s.capacity) { s.count = people.length; return { ok: false, reason: 'full', sessions: publicList(sessions) }; }

      const digits = f.phone.replace(/\D/g, '');
      const dup = people.some(pg => ((pg.properties['연락처'] || {}).phone_number || '').replace(/\D/g, '') === digits);
      if (dup) return { ok: false, reason: 'dup', message: '이 연락처로 이미 신청하셨어요. 그날 만나요!', sessions: publicList(sessions) };

      const created = await createApplicant(f);

      // 마지막 자리에 동시에 들어온 경우를 위한 재확인: 신청 순서가 정원 밖이면 방금 저장한 건 지워요.
      await sleep(700);
      const after = await activeApplicants(s.id);
      if (!after.some(x => x.id === created.id)) after.push(created);
      const rank = after.findIndex(x => x.id === created.id);
      if (rank >= s.capacity) {
        await trashPage(created.id);
        s.count = s.capacity;
        return { ok: false, reason: 'full', sessions: publicList(sessions) };
      }
      s.count = after.length;
      return { ok: true, sessions: publicList(sessions) };
    });
    res.status(200).json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: '신청을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
};

function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
