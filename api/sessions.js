// GET /api/sessions : 공개된 다가오는 회차와 상태(모집 중/마감 임박/마감)
const { loadSessions, publicList } = require('../lib/notion');

module.exports = async (req, res) => {
  try {
    const list = publicList(await loadSessions());
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');
    res.status(200).json(list);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: '일정을 불러오지 못했어요.' });
  }
};
