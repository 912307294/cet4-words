/* ============================================================
   四级单词 v3 · 核心逻辑
   四栏导航（复习/选词/统计/我的）· 多选书规划 · 英中/中英模式
   四态统计 · 遗忘曲线 · 三级发音降级 · 进度按词共享
   ============================================================ */

// ===== 基础工具 =====
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = n => String(n).padStart(2, '0');
function dstr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function today() { return dstr(new Date()); }
function addDays(ds, n) { const d = new Date(ds + 'T12:00:00'); d.setDate(d.getDate() + n); return dstr(d); }
function shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
const WMAP = {}; WORDS.forEach(w => WMAP[w.word] = w);
const BSETS = {}; BOOKS.forEach(b => BSETS[b.id] = new Set(WORDS.filter(w => w.b.includes(b.id)).map(w => w.word)));
const FREQ_TAG = { 1: '高频', 2: '核心', 3: '常考' };
const bookName = id => (BOOKS.find(b => b.id === id) || {}).name || '';
const MODE_LABEL = { en2zh: '英中', zh2en: '中英' };

// ===== 可扩展词书接口（预留：后续云词书/自定义词书走这里） =====
// REGISTER_BOOK({ id: 5, name: '考研核心', words: [{word, pos, meaning, ...}] })
function REGISTER_BOOK(def) {
  if (!def || !def.id || !Array.isArray(def.words)) return false;
  BOOKS.push({ id: def.id, name: def.name });
  BSETS[def.id] = new Set();
  def.words.forEach(w => {
    if (!WMAP[w.word]) { WMAP[w.word] = w; WORDS.push(w); }
    BSETS[def.id].add(w.word);
  });
  return true;
}

// ===== 状态与存储（v1 → v2/v3 迁移） =====
const LS_KEY = 'cet4_state_v2';
const LS_OLD = 'cet4_state_v1';
function defaultState() {
  return {
    v: 3,
    settings: { goal: 30, autoSpeak: true, dark: false, accent: 'us', mode: 'en2zh', selectedBooks: [1, 2, 3, 4], book: 1, mainBook: 1 },
    progress: {}, activity: {}, wrong: {}, learned: { date: '', count: 0 }, log: []
  };
}
function migrateV1(s) {
  const d = defaultState();
  const prog = {}, wrong = {};
  for (const id in (s.progress || {})) { const w = MIGRATE[id]; if (w) prog[w] = s.progress[id]; }
  for (const id in (s.wrong || {})) { const w = MIGRATE[id]; if (w) wrong[w] = s.wrong[id]; }
  return { v: 3, settings: Object.assign(d.settings, s.settings || {}), progress: prog, activity: s.activity || {}, wrong, learned: s.learned || d.learned, log: [] };
}
function loadState() {
  try {
    let raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && (s.v === 2 || s.v === 3)) {
        const d = defaultState();
        const settings = Object.assign(d.settings, s.settings || {});
        if (!Array.isArray(settings.selectedBooks) || !settings.selectedBooks.length) settings.selectedBooks = d.settings.selectedBooks;
        if (!settings.selectedBooks.includes(settings.mainBook)) settings.mainBook = settings.selectedBooks[0];
        return { v: 3, settings, progress: s.progress || {}, activity: s.activity || {}, wrong: s.wrong || {}, learned: s.learned || d.learned, log: Array.isArray(s.log) ? s.log.slice(-2000) : [] };
      }
    }
    const old = localStorage.getItem(LS_OLD);
    if (old) { const s = JSON.parse(old); if (s && s.v === 1) { const m = migrateV1(s); localStorage.setItem(LS_KEY, JSON.stringify(m)); return m; } }
    return defaultState();
  } catch (e) { return defaultState(); }
}
let S = loadState();
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { } }
const curBook = () => S.settings.book;
const inBook = (w, b) => w.b.includes(b);
const selectedIds = () => S.settings.selectedBooks || [1, 2, 3, 4];
function selectedSet(state) {
  const ids = (state.settings.selectedBooks && state.settings.selectedBooks.length) ? state.settings.selectedBooks : [1, 2, 3, 4];
  return new Set(WORDS.filter(w => ids.some(b => w.b.includes(b))).map(w => w.word));
}

// ===== 记忆调度（简化 SM-2，纯函数便于自检） =====
function newEntry() { return { st: 'learning', ease: 2.5, iv: 0, due: '', rc: 0, wc: 0, sk: 0, first: '', last: '' }; }
function rateEntry(p, r, t) {
  p.rc++; p.last = r;
  if (r === 'know') {
    p.sk++;
    p.ease = Math.min(3, +(p.ease + 0.15).toFixed(2));
    p.iv = p.iv === 0 ? 1 : Math.min(180, Math.round(p.iv * p.ease));
    p.st = (p.sk >= 4 && p.iv >= 30) || p.iv >= 180 ? 'mastered' : (p.iv >= 7 ? 'review' : 'learning');
    p.due = addDays(t, p.iv);
  } else if (r === 'fuzzy') {
    p.sk = 0; p.ease = Math.max(1.3, +(p.ease - 0.05).toFixed(2));
    p.iv = Math.max(1, p.iv); p.st = 'learning'; p.due = addDays(t, 1);
  } else {
    p.sk = 0; p.ease = Math.max(1.3, +(p.ease - 0.2).toFixed(2));
    p.iv = 1; p.wc++; p.st = 'learning'; p.due = addDays(t, 1);
  }
  return p;
}
// 复习日志：记录评分前计划间隔 iv，用于个人遗忘曲线分桶（上限 2000 条）
function pushLog(state, word, plannedIv, r, t) {
  const log = state.log || (state.log = []);
  log.push({ w: word, d: t, iv: plannedIv, r: r });
  if (log.length > 2000) log.splice(0, log.length - 2000);
}
// 失败词当组重学：每词最多重学 2 次，防死循环
function shouldRelearn(session, word) {
  const n = (session.relearn && session.relearn[word]) || 0;
  return n < 2;
}
function requeueWord(session, word) {
  session.relearn = session.relearn || {};
  session.relearn[word] = (session.relearn[word] || 0) + 1;
  session.ids.push(word);
}
function ensureEntry(word, t) {
  if (!S.progress[word]) { S.progress[word] = newEntry(); S.progress[word].first = t; }
  return S.progress[word];
}
function fourState(word) {
  const p = S.progress[word];
  if (!p) return 'fresh';
  if (S.wrong[word]) return 'weak';
  if (p.st === 'mastered') return 'known';
  return 'normal';
}
function dueIds(state, t) {
  const ws = selectedSet(state), arr = [];
  for (const w of Object.keys(state.progress)) { const p = state.progress[w]; if (ws.has(w) && p.st !== 'mastered' && p.due && p.due <= t) arr.push(w); }
  arr.sort((a, b) => {
    const wa = WMAP[a], wb = WMAP[b], pa = state.progress[a], pb = state.progress[b];
    return (wa.freq - wb.freq) || (pa.ease - pb.ease) || (pa.due < pb.due ? -1 : pa.due > pb.due ? 1 : 0);
  });
  return arr.slice(0, Math.round(state.settings.goal * 2.5));
}
function newIds(state, t) {
  const learned = state.learned.date === t ? state.learned.count : 0;
  const remain = Math.max(0, state.settings.goal - learned);
  if (remain === 0) return [];
  const ids = (state.settings.selectedBooks && state.settings.selectedBooks.length) ? state.settings.selectedBooks : [1, 2, 3, 4];
  const main = state.settings.mainBook || ids[0];
  const order = [main, ...ids.filter(b => b !== main)];
  const byFreq = (a, b) => (a.freq - b.freq) || a.word.localeCompare(b.word);
  const out = [], seen = new Set();
  for (const b of order) {
    if (out.length >= remain) break;
    const cand = WORDS.filter(w => w.b.includes(b) && !state.progress[w.word] && !seen.has(w.word)).sort(byFreq);
    for (const w of cand) { if (out.length >= remain) break; out.push(w.word); seen.add(w.word); }
  }
  return out;
}
// 主书回退：取消勾选主书时，主书自动落到剩余第一本
function nextMainBook(ids, main) { return ids.includes(main) ? main : (ids[0] || 1); }
function bumpActivity(t, k) { const a = S.activity[t] || (S.activity[t] = { l: 0, r: 0, t: 0 }); a[k]++; }
function markLearned(t) { if (S.learned.date !== t) S.learned = { date: t, count: 0 }; S.learned.count++; }
function learnedToday() { return S.learned.date === today() ? S.learned.count : 0; }
function actToday(k) { const a = S.activity[today()]; return a ? (a[k] || 0) : 0; }
function studiedToday() { return actToday('l') + actToday('r') + actToday('t'); }
function streakDays() {
  let n = 0, d = today();
  const act = x => { const a = S.activity[x]; return a ? a.l + a.r + a.t : 0; };
  if (!act(d)) d = addDays(d, -1);
  while (act(d) > 0) { n++; d = addDays(d, -1); }
  return n;
}
function countsBook(id) {
  const bs = BSETS[id], c = { known: 0, normal: 0, weak: 0, fresh: 0, learned: 0, mastered: 0, wrong: 0, due: 0, total: bs.size };
  for (const w of bs) {
    c[fourState(w)]++;
    const p = S.progress[w];
    if (p) c.learned++;
    if (p && p.st === 'mastered') c.mastered++;
    if (S.wrong[w]) c.wrong++;
    if (p && p.st !== 'mastered' && p.due && p.due <= today()) c.due++;
  }
  return c;
}
function countsSel() {
  const ws = selectedSet(S), c = { learned: 0, mastered: 0, wrong: 0, due: 0, fresh: 0, total: ws.size };
  for (const w of ws) {
    const p = S.progress[w];
    if (!p) { c.fresh++; continue; }
    c.learned++;
    if (p.st === 'mastered') c.mastered++;
    if (S.wrong[w]) c.wrong++;
    if (p.st !== 'mastered' && p.due && p.due <= today()) c.due++;
  }
  return c;
}
function estDays(c) { return Math.ceil((c.fresh + c.due) / Math.max(1, S.settings.goal)); }

// ===== 个人遗忘曲线：按「计划间隔」分桶统计保留率 =====
// 桶：1 / 2-3 / 4-7 / 8-14 / 15-30 / 31+ 天；认识=1，模糊=0.5，不认识=0；新词首评(iv=0)不计入
const CURVE_MIN_SAMPLES = 30;
const RET_BUCKETS = [
  { lo: 1, hi: 1, x: 1 }, { lo: 2, hi: 3, x: 2.5 }, { lo: 4, hi: 7, x: 5.5 },
  { lo: 8, hi: 14, x: 11 }, { lo: 15, hi: 30, x: 11 }, { lo: 31, hi: 9999, x: 11 }
];
function retentionCurve(log) {
  const usable = (log || []).filter(e => e.iv >= 1);
  const n = usable.length;
  if (n < CURVE_MIN_SAMPLES) return { n, points: null };
  const buckets = RET_BUCKETS.map(() => ({ sum: 0, n: 0 }));
  for (const e of usable) {
    const i = RET_BUCKETS.findIndex(b => e.iv >= b.lo && e.iv <= b.hi);
    if (i < 0) continue;
    buckets[i].n++;
    buckets[i].sum += e.r === 'know' ? 1 : e.r === 'fuzzy' ? 0.5 : 0;
  }
  // 桶 → 曲线点：x=1 / 2.5 / 5.5 / 11（≥8 天的桶合并到末点）
  const raw = [];
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i], x = RET_BUCKETS[i].x;
    if (!b.n) continue;
    const last = raw[raw.length - 1];
    if (last && last.x === x) { last.sum += b.sum; last.n += b.n; }
    else raw.push({ x, sum: b.sum, n: b.n });
  }
  const points = [{ x: 0, y: 100, n }];
  let prevY = 100;
  for (const b of raw) {
    let y = b.sum / b.n * 100;
    if (b.n < 5) y = (y + prevY) / 2; // 小样本向邻点平滑
    y = Math.max(0, Math.min(100, Math.round(y * 10) / 10));
    points.push({ x: b.x, y, n: b.n });
    prevY = y;
  }
  return { n, points: points.length > 1 ? points : null };
}

// ===== 完成日期：按当前调度规则逐日模拟（新词 goal/天 + 到期复习全部完成）=====
function predictFinish(state, t) {
  const ws = selectedSet(state), goal = Math.max(1, state.settings.goal);
  let fresh = 0;
  const q = [];
  for (const w of ws) {
    const p = state.progress[w];
    if (!p) fresh++;
    else if (p.st !== 'mastered') q.push({ due: p.due || t, iv: Math.max(1, p.iv), ease: p.ease, sk: p.sk });
  }
  if (!fresh && !q.length) return t;
  let day = t;
  for (let d = 0; d < 730; d++) {
    // 当日到期复习（假设全部评「认识」）
    for (let i = q.length - 1; i >= 0; i--) {
      const e = q[i];
      if (e.due > day) continue;
      e.sk++; e.ease = Math.min(3, +(e.ease + 0.15).toFixed(2));
      e.iv = Math.min(180, Math.round(e.iv * e.ease));
      if ((e.sk >= 4 && e.iv >= 30) || e.iv >= 180) { q.splice(i, 1); continue; }
      e.due = addDays(day, e.iv);
    }
    // 当日新词
    const take = Math.min(goal, fresh);
    fresh -= take;
    for (let k = 0; k < take; k++) q.push({ due: addDays(day, 1), iv: 1, ease: 2.65, sk: 1 });
    if (!fresh && !q.length) return day;
    day = addDays(day, 1);
  }
  return null; // >2 年
}

// ===== 发音：CDN mp3 → 词典发音 → 浏览器 TTS =====
let enVoice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  enVoice = vs.find(v => /en[-_]US/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speakTTS(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.settings.accent === 'uk' ? 'en-GB' : 'en-US';
    if (enVoice) u.voice = enVoice; u.rate = 0.9;
    speechSynthesis.speak(u);
  } catch (e) { }
}
function dictvoiceUrl(word, ac) { return 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(word) + '&type=' + (ac === 'uk' ? 1 : 2); }
function audioChain(word, ac) {
  const urls = [];
  const m = AUDIO[word];
  if (m && m[ac]) urls.push(m[ac]);
  urls.push(dictvoiceUrl(word, ac));
  return urls;
}
let curAudio = null;
function tryPlay(url, onFail) {
  const a = new Audio();
  let done = false;
  const finish = ok => { if (done) return; done = true; clearTimeout(to); if (!ok) onFail(); };
  const to = setTimeout(() => { a.src = ''; finish(false); }, 4500);
  a.oncanplaythrough = () => { if (done) return; done = true; clearTimeout(to); a.play().catch(() => onFail()); };
  a.onerror = () => finish(false);
  a.src = url;
  curAudio = a;
}
function playWord(word) {
  if (curAudio) { try { curAudio.pause(); } catch (e) { } }
  const ac = S.settings.accent;
  const chain = audioChain(word, ac);
  const step = i => {
    if (i >= chain.length) { speakTTS(word); return; }
    tryPlay(chain[i], () => step(i + 1));
  };
  step(0);
}
function phonFor(w, ac) { return ac === 'uk' ? (w.phUK || w.phUS) : (w.phUS || w.phUK); }

// ===== v3.1 词卡增强（ENRICH：义项/英英/考试标签/词形/词根/关联词） =====
const TAG_LABEL = { zk: '中考', gk: '高考', cet4: '四级', cet6: '六级', ky: '考研', toefl: '托福', ielts: '雅思', gre: 'GRE' };
const TAG_ORDER = ['cet4', 'cet6', 'ky', 'gk', 'zk', 'toefl', 'ielts', 'gre'];
const FORM_LABEL = { p: '过去式', d: '过去分词', i: '现在分词', '3': '三单', s: '复数', r: '比较级', t: '最高级' };
const enrichOf = word => ENRICH[word] || {};
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function hlEx(w, txt) {
  const alts = [w.word, ...Object.values(enrichOf(w.word).f || {})];
  const re = new RegExp('\\b(' + [...new Set(alts)].sort((a, b) => b.length - a.length).map(escRe).join('|') + ')\\b', 'gi');
  return esc(txt).replace(re, '<b class="hl">$1</b>');
}
function examTagsHtml(word, max) {
  const t = enrichOf(word).t || [];
  const picked = TAG_ORDER.filter(k => t.includes(k)).slice(0, max || 3);
  if (!picked.length) return '';
  return '<div class="tag-row">' + picked.map(k => '<span class="badge ' + (k === 'cet4' || k === 'cet6' ? 'acc' : 'gray') + '">' + TAG_LABEL[k] + '</span>').join('') + '</div>';
}
function sensesHtml(word) {
  const s = enrichOf(word).s || [];
  if (s.length <= 1) return '';
  return '<details class="xsec"><summary>更多义项 · ' + s.length + '</summary><div class="xbody">' +
    s.map(x => '<div class="sense-line">' + (x[0] ? '<span class="fc-pos">' + esc(x[0]) + '</span>' : '') + '<span>' + esc(x[1]) + '</span></div>').join('') + '</div></details>';
}
function formsHtml(word) {
  const f = enrichOf(word).f || {};
  const keys = Object.keys(FORM_LABEL).filter(k => f[k]);
  if (!keys.length) return '';
  return '<details class="xsec"><summary>词形变化 · ' + keys.length + '</summary><div class="xbody form-chips">' +
    keys.map(k => '<span class="form-chip">' + FORM_LABEL[k] + '<b>' + esc(f[k]) + '</b></span>').join('') + '</div></details>';
}
function rootHtml(word) {
  const e = enrichOf(word);
  if (!e.r && !e.a) return '';
  let body = '';
  if (e.r) body += '<div>' + esc(e.r).replace(/\n/g, '<br>') + '</div>';
  if (e.a) body += '<div class="sub-line">' + esc(e.a).replace(/\n/g, '<br>') + '</div>';
  if (e.fam && e.fam.length) body += '<div class="sub-line form-chips" style="margin-top:8px">' + e.fam.map(x => '<button class="fam-chip" data-fam="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>';
  return '<details class="xsec"><summary>词根·词缀' + (e.fam && e.fam.length ? ' · 关联词 ' + e.fam.length : '') + '</summary><div class="xbody">' + body + '</div></details>';
}
function defEnHtml(word) {
  const d = enrichOf(word).d || [];
  if (!d.length) return '';
  return '<details class="xsec"><summary>英英释义</summary><div class="xbody">' +
    d.map(x => '<div class="sub-line">' + esc(x) + '</div>').join('') + '</div></details>';
}
function enrichHtml(word) { return sensesHtml(word) + formsHtml(word) + rootHtml(word) + defEnHtml(word); }
function bindFam(root) {
  (root || document).querySelectorAll('[data-fam]').forEach(b => b.onclick = ev => { ev.stopPropagation(); openWordDetail(b.dataset.fam); });
}
const SPK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';

// ===== 提示与弹窗 =====
let toastTimer = null;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
}
function openModal(html, bind) {
  $('#modalRoot').innerHTML = '<div class="mask"><div class="modal">' + html + '</div></div>';
  const mask = $('#modalRoot .mask');
  mask.addEventListener('click', e => { if (e.target === mask) closeModal(); });
  if (bind) bind($('#modalRoot .modal'));
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function confirmBox(title, msg, okText, danger, onOk) {
  openModal('<h3>' + esc(title) + '</h3><p class="sub small" style="margin:0 0 18px">' + esc(msg) + '</p>' +
    '<div class="row" style="justify-content:flex-end"><button class="btn line sm" id="mCancel">取消</button>' +
    '<button class="btn sm ' + (danger ? 'danger' : 'primary') + '" id="mOk">' + esc(okText) + '</button></div>',
    root => {
      root.querySelector('#mCancel').onclick = closeModal;
      root.querySelector('#mOk').onclick = () => { closeModal(); onOk(); };
    });
}

// ===== 路由 =====
let current = 'select';
let session = null, test = null, learnOverride = false;
let libFilter = 'all', libQuery = '', libScope = 'sel', libPage = 1;
const LIB_PAGE = 50;
let statsTab = 'curve';
const TITLES = { select: '选词', learn: '学习', review: '复习', wrong: '错词本', test: '测试', library: '词库', stats: '统计', me: '我的', selftest: '自检' };
const routes = { select: renderSelect, learn: renderLearn, review: renderReview, wrong: renderWrong, test: renderTest, library: renderLibrary, stats: renderStats, me: renderMe, selftest: renderSelftest };
function nav(name) { location.hash = '#/' + name; }
function route() {
  const m = (location.hash || '#/select').match(/^#\/(\w+)/);
  const name = m && routes[m[1]] ? m[1] : 'select';
  current = name; session = null; test = null; learnOverride = false;
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.nav === name));
  $('#topTitle').textContent = TITLES[name];
  refreshReviewBadge();
  try { routes[name](); }
  catch (e) { console.error(e); $('#view').innerHTML = '<pre class="tiny" style="white-space:pre-wrap;color:var(--red)">渲染异常：' + esc(e.message) + '\n' + esc(e.stack || '') + '</pre>'; }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
function refreshReviewBadge() {
  const el = $('#reviewBadge');
  if (!el) return;
  const n = countsSel().due;
  el.textContent = n; el.style.display = n > 0 ? 'flex' : 'none';
}

// ===== 选词页（首页概览 + 词书卡片） =====
// 今日新词配额按「主书优先」归因到供给书
function newQuotaByBook() {
  const ids = selectedIds(), main = S.settings.mainBook || ids[0];
  const order = [main, ...ids.filter(b => b !== main)];
  const map = {};
  for (const w of newIds(S, today())) {
    const b = order.find(x => WMAP[w].b.includes(x));
    if (b) map[b] = (map[b] || 0) + 1;
  }
  return map;
}
function renderSelect() {
  const c = countsSel(), goal = S.settings.goal, st = streakDays();
  const nl = learnedToday(), rv = actToday('r'), lt = studiedToday();
  const d = new Date(), wk = '日一二三四五六'[d.getDay()];
  const quota = newQuotaByBook();
  const fin = predictFinish(S, today());
  const finText = fin === today() ? '所选词书已全部掌握 🎉' : fin ? '按每日新学 ' + goal + ' 词模拟，预计 ' + fin + ' 学完并巩固所选词书' : '按当前速度需 2 年以上，建议调大每日新词量';
  const pathOn = selectedIds().length === 1 && selectedIds()[0] === 1;
  $('#view').innerHTML =
    '<div class="between"><div><div class="hero-date">' + (d.getMonth() + 1) + '月' + d.getDate() + '日 · 周' + wk + '</div><div class="hero-title">今日选词</div></div>' +
    (st > 0 ? '<span class="badge acc">连续 ' + st + ' 天</span>' : '<span class="badge gray">今天还没打卡</span>') + '</div>' +
    '<div class="tiles mt12">' +
    '<div class="tile tile-btn" id="goalTile" title="点击调整每日新词目标"><div class="num">' + (nl + rv) + '</div><div class="lbl">今日学习 · 新学 ' + nl + ' · 复习 ' + rv + '</div><div class="pbar mt8"><i style="width:' + Math.min(100, lt / goal * 100) + '%"></i></div><div class="tiny sub mt8">每日新词目标 ' + goal + ' · 点击调整</div></div>' +
    '<div class="tile"><div class="num">' + MODE_LABEL[S.settings.mode] + '</div><div class="lbl">记忆模式 · 点卡片切换</div>' +
    '<div class="row mt8" style="gap:6px"><button class="chip sm-chip' + (S.settings.mode === 'en2zh' ? ' on' : '') + '" data-mode="en2zh">英中</button><button class="chip sm-chip' + (S.settings.mode === 'zh2en' ? ' on' : '') + '" data-mode="zh2en">中英</button></div></div>' +
    '</div>' +
    '<div class="state-row mt12">' +
    '<div class="state-block"><div class="sb-num">' + c.due + '<span class="sub">/' + c.total + '</span></div><div class="sb-lbl">待复习</div></div>' +
    '<div class="state-block"><div class="sb-num">' + c.fresh + '</div><div class="sb-lbl">待新学</div></div>' +
    '</div>' +
    '<div class="tiny sub mt8">计数跨书按词去重（所选共 ' + c.total + ' 词）· ' + esc(finText) + '</div>' +
    (pathOn ? '' : '<div class="path-banner mt12"><div class="grow"><b>推荐路径</b><span class="small sub">　核心 800 → 大纲全量 → 六级衔接</span></div><button class="btn line sm" id="applyPath">先攻核心 800</button></div>') +
    '<div class="book-list mt16">' + BOOKS.map(b => bookCardHtml(b.id, quota)).join('') + '</div>' +
    '<div class="card mt12"><div class="between"><div><div style="font-weight:700">已选单词</div><div class="small sub mt8">快速筛选当前规划词书内的单词</div></div></div>' +
    '<div class="chips"><button class="chip" data-lib="all">全部</button><button class="chip" data-lib="wrong">顽固</button><button class="chip" data-lib="mastered">熟知</button><button class="chip" data-lib="fresh">未学</button></div></div>' +
    '<div class="add-book" id="addBookBtn"><span class="add-ico">＋</span><div class="grow"><div class="t">添加词书</div><div class="d">云词库 / 自定义词书，后续版本接入</div></div></div>' +
    '<p class="tiny sub mt16" style="text-align:center">进度按词共享 · ★ 为新词优先书 · 数据存本机浏览器</p>';
  // 记忆模式
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); toast('记忆模式：' + MODE_LABEL[b.dataset.mode]); renderSelect(); });
  // 每日目标
  $('#goalTile').onclick = openGoalModal;
  // 推荐路径
  const ap = $('#applyPath');
  if (ap) ap.onclick = () => { S.settings.selectedBooks = [1]; S.settings.mainBook = 1; save(); toast('已切换：先攻核心 800'); renderSelect(); };
  // 词书勾选 / 主书 / 菜单
  document.querySelectorAll('[data-toggle-book]').forEach(b => b.onclick = () => toggleBook(+b.dataset.toggleBook));
  document.querySelectorAll('[data-main-book]').forEach(b => b.onclick = () => setMainBook(+b.dataset.mainBook));
  document.querySelectorAll('[data-book-menu]').forEach(b => b.onclick = () => openBookMenu(+b.dataset.bookMenu));
  document.querySelectorAll('[data-lib]').forEach(b => b.onclick = () => { libFilter = b.dataset.lib; libPage = 1; nav('library'); });
  $('#addBookBtn').onclick = () => toast('自定义 / 云词书将在后续版本接入');
}
function openGoalModal() {
  const goal = S.settings.goal;
  const opts = [10, 20, 30, 50, 80, 100];
  openModal('<h3>每日新词目标</h3><p class="sub small" style="margin:0 0 14px">复习量由到期词决定，不设上限；这里只控制每天学多少新词。</p>' +
    '<div class="chips">' + opts.map(n => '<button class="chip' + (n === goal ? ' on' : '') + '" data-goal="' + n + '">' + n + ' 词</button>').join('') + '</div>' +
    '<div class="row mt16"><input id="goalInput" type="number" min="5" max="200" value="' + goal + '" class="input grow"><button class="btn primary sm" id="goalOk">保存</button></div>',
    root => {
      root.querySelectorAll('[data-goal]').forEach(b => b.onclick = () => { S.settings.goal = +b.dataset.goal; save(); closeModal(); toast('每日新词：' + S.settings.goal); renderSelect(); });
      root.querySelector('#goalOk').onclick = () => {
        const v = Math.max(5, Math.min(200, Math.round(+root.querySelector('#goalInput').value || goal)));
        S.settings.goal = v; save(); closeModal(); toast('每日新词：' + v); renderSelect();
      };
    });
}
function openBookMenu(id) {
  openModal('<h3>《' + esc(bookName(id)) + '》</h3>' +
    '<div class="menu-list mt12">' +
    '<button class="menu-item" id="bmLib">📖　查看本书词库</button>' +
    '<button class="menu-item danger" id="bmReset">🗑　重置本书进度…</button>' +
    '</div>',
    root => {
      root.querySelector('#bmLib').onclick = () => { closeModal(); S.settings.book = id; save(); nav('library'); };
      root.querySelector('#bmReset').onclick = () => { closeModal(); resetBook(id); };
    });
}
function setMainBook(id) {
  if (!selectedIds().includes(id)) {
    const ids = selectedIds(); ids.push(id); S.settings.selectedBooks = ids;
  }
  S.settings.mainBook = id; save();
  toast('新词优先：《' + bookName(id) + '》'); renderSelect();
}
function bookCardHtml(id, quota) {
  const b = BOOKS.find(x => x.id === id), c = countsBook(id), on = selectedIds().includes(id);
  const isMain = on && (S.settings.mainBook || selectedIds()[0]) === id;
  const seg = v => Math.round(v / Math.max(1, c.total) * 100);
  const bar =
    (c.known ? '<i style="width:' + seg(c.known) + '%;background:var(--green)"></i>' : '') +
    (c.normal ? '<i style="width:' + seg(c.normal) + '%;background:var(--amber)"></i>' : '') +
    (c.weak ? '<i style="width:' + seg(c.weak) + '%;background:var(--red)"></i>' : '') +
    (c.fresh ? '<i style="width:' + seg(c.fresh) + '%;background:var(--line)"></i>' : '');
  const initial = b.name.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '').charAt(0) || '词';
  const hint = id === 2 ? '<div class="tiny sub mt8">包含核心 800 与柯林斯 875，勾选多本不会重复学</div>' : '';
  const quotaLine = isMain && quota && quota[id] ? '<div class="tiny acc mt8">今日新词配额：本书 ' + quota[id] + ' 词</div>' : '';
  return '<div class="book-card' + (on ? '' : ' off') + (isMain ? ' main' : '') + '" data-book-card="' + id + '">' +
    '<div class="book-head">' +
    '<div class="avatar">' + esc(initial) + '</div>' +
    '<div class="grow"><div class="book-name">' + esc(b.name) + (isMain ? ' <span class="badge acc sm-badge">新词优先</span>' : '') + '</div>' +
    '<div class="book-meta">熟知 ' + c.known + ' ｜ 一般 ' + c.normal + ' ｜ 不熟 ' + c.weak + ' ｜ 未学 ' + c.fresh + '</div></div>' +
    '<button class="star-btn' + (isMain ? ' on' : '') + '" data-main-book="' + id + '" aria-label="设为新词优先书" title="设为新词优先书">' + (isMain ? '★' : '☆') + '</button>' +
    '<button class="round-check' + (on ? ' on' : '') + '" data-toggle-book="' + id + '" aria-label="勾选纳入规划">' + (on ? '✓' : '') + '</button>' +
    '</div>' +
    '<div class="seg-bar">' + bar + '</div>' +
    '<div class="between mt8"><div class="small sub">' + c.learned + ' / ' + c.total + ' 词 · 待复习 ' + c.due + '</div>' +
    '<button class="link-btn" data-book-menu="' + id + '">···</button></div>' +
    hint + quotaLine +
    '</div>';
}
function toggleBook(id) {
  const ids = selectedIds();
  const i = ids.indexOf(id);
  if (i >= 0) {
    if (ids.length <= 1) { toast('至少保留一本词书'); return; }
    ids.splice(i, 1);
  } else ids.push(id);
  S.settings.selectedBooks = ids;
  S.settings.mainBook = nextMainBook(ids, S.settings.mainBook);
  save(); route();
}
function resetBook(id) {
  const c = countsBook(id);
  confirmBox('重置《' + bookName(id) + '》？', '将清除本书 ' + c.learned + ' 条学习记录与错词标记，不可恢复。', '确认重置', true, () => {
    const bs = BSETS[id];
    for (const w of bs) { delete S.progress[w]; delete S.wrong[w]; }
    save(); toast('本书进度已重置'); route();
  });
}

// ===== 卡片会话 =====
function startSession(mode, ids) {
  session = { mode, ids, i: 0, flipped: false, lock: false, results: { know: 0, fuzzy: 0, forgot: 0 } };
  renderCard();
}
function renderLearn() {
  if (session && session.mode === 'learn') { renderCard(); return; }
  const t = today(), due = countsSel().due;
  if (due > 0 && !learnOverride) {
    $('#view').innerHTML = '<div class="center-box"><div class="big-ico">⏰</div><h2>先复习，再学新词</h2>' +
      '<p>当前规划词书还有 <b>' + due + '</b> 个词到期，复习清空后新词额度才开放。</p>' +
      '<div class="mt24"><button class="btn primary block" id="gReview">去复习 · ' + due + ' 词</button></div>' +
      '<div class="mt12"><button class="btn line block" id="gOverride">仍要学新词</button></div></div>';
    $('#gReview').onclick = () => nav('review');
    $('#gOverride').onclick = () => { learnOverride = true; renderLearn(); };
    return;
  }
  const ids = newIds(S, t);
  if (!ids.length) {
    const done = learnedToday() >= S.settings.goal;
    $('#view').innerHTML = '<div class="center-box"><div class="big-ico">✓</div><h2>' +
      (done ? '今日新词已完成' : '当前规划词书已全部学过') + '</h2><p>' +
      (done ? '明天再来，或换一组 / 做一轮测试。' : '勾选更多词书，或去复习测试把词记牢。') + '</p>' +
      '<div class="mt24 row" style="justify-content:center"><button class="btn ghost" data-go="review">去复习</button><button class="btn line" data-go="test">去测试</button></div></div>';
    $('#view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => nav(b.dataset.go));
    return;
  }
  startSession('learn', ids);
}
function renderReview() {
  if (session && session.mode === 'review') { renderCard(); return; }
  const t = today(), ids = dueIds(S, t);
  if (!ids.length) {
    const hasLearned = Object.keys(S.progress).length > 0;
    $('#view').innerHTML = '<div class="center-box"><div class="big-ico">🎉</div><h2>复习队列已清空</h2>' +
      '<p>' + (hasLearned ? '到期的词都过完了，保持节奏。' : '还没有学过词，先去学新词吧。') + '</p>' +
      '<div class="mt24 row" style="justify-content:center"><button class="btn primary" data-go="learn">去学新词</button><button class="btn line" data-go="select">回选词</button></div></div>';
    $('#view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => nav(b.dataset.go));
    return;
  }
  startSession('review', ids);
}
function renderWrong() {
  if (session && session.mode === 'wrong') { renderCard(); return; }
  const ws = selectedSet(S);
  const ids = Object.keys(S.wrong).filter(w => WMAP[w] && ws.has(w));
  if (!ids.length) {
    $('#view').innerHTML = '<div class="center-box"><div class="big-ico">📕</div><h2>错词本是空的</h2><p>测试或卡片中标记「不认识」的词会自动收进来。</p>' +
      '<div class="mt24"><button class="btn primary" data-go="test">去测试</button></div></div>';
    $('#view').querySelector('[data-go]').onclick = () => nav('test');
    return;
  }
  startSession('wrong', shuffle(ids));
}
function renderCard() {
  const s = session, w = WMAP[s.ids[s.i]], ac = S.settings.accent, mode = S.settings.mode;
  const modeName = { learn: '学习', review: '复习', wrong: '错词' }[s.mode];
  const enMode = mode === 'en2zh';
  $('#view').innerHTML =
    '<div class="sess-head"><span class="badge acc">' + modeName + ' · ' + MODE_LABEL[mode] + '</span><span class="cnt">' + (s.i + 1) + ' / ' + s.ids.length + '</span>' +
    '<button class="icon-btn spk-mini" id="spkTop" aria-label="播放发音">' + SPK_SVG + '</button>' +
    '<button class="acc-btn" id="accBtn">' + (ac === 'us' ? '美' : '英') + '</button>' +
    '<button class="btn line sm" id="sessExit">退出</button></div>' +
    '<div class="pbar"><i style="width:' + (s.i / s.ids.length * 100) + '%"></i></div>' +
    '<div class="fc-wrap mt16"><div class="fc" id="fc">' +
    (enMode ? enFront(w) : zhFront(w)) +
    (enMode ? enBack(w) : zhBack(w)) +
    '</div></div>' +
    '<div id="rateArea">' + (s.flipped ? rateRowHtml() : '<div class="flip-placeholder">翻面后选择熟悉程度</div>') + '</div>' +
    '<div class="key-hint">空格 翻面 · 1 认识 · 2 模糊 · 3 不认识 · → 跳过</div>';
  $('#sessExit').onclick = () => nav('select');
  $('#fc').onclick = e => { if (e.target.closest('.spk-mini') || e.target.closest('.acc-btn') || e.target.closest('details') || e.target.closest('summary') || e.target.closest('.fam-chip')) return; flip(); };
  bindFam($('#fc'));
  $('#spkTop').onclick = () => playWord(w.word);
  $('#accBtn').onclick = () => { S.settings.accent = ac === 'us' ? 'uk' : 'us'; save(); renderCard(); toast('口音：' + (S.settings.accent === 'us' ? '美音' : '英音')); };
  bindRate();
  if (s.flipped) $('#fc').classList.add('flipped');
}
function enFront(w) {
  return '<div class="fc-face fc-front"><div class="fc-word">' + esc(w.word) + '</div><div class="fc-phon">' + esc(phonFor(w, S.settings.accent)) + '</div>' +
    '<div class="fc-hint">点击卡片或按空格翻面</div></div>';
}
function zhFront(w) {
  return '<div class="fc-face fc-front"><div class="fc-mean"><span class="fc-pos">' + esc(w.pos) + '</span>' + esc(w.meaning) + '</div>' +
    '<div class="fc-hint">看释义回想单词，点击翻面核对</div></div>';
}
function enBack(w) {
  return '<div class="fc-face fc-back"><div class="row" style="width:100%"><div class="fc-word grow">' + esc(w.word) + '</div></div>' +
    '<div class="fc-phon">' + esc(phonFor(w, S.settings.accent)) + (w.collins ? ' <span class="stars">★' + w.collins + '</span>' : '') + '</div>' +
    examTagsHtml(w.word) +
    '<div class="fc-mean"><span class="fc-pos">' + esc(w.pos) + '</span>' + esc(w.meaning) + '</div>' + exBlock(w) + enrichHtml(w.word) + '</div>';
}
function zhBack(w) {
  return '<div class="fc-face fc-back"><div class="fc-word">' + esc(w.word) + '</div><div class="fc-phon">' + esc(phonFor(w, S.settings.accent)) + '</div>' +
    examTagsHtml(w.word) + exBlock(w) + enrichHtml(w.word) + '</div>';
}
function exBlock(w) {
  return w.ex ? '<div class="fc-ex"><div class="en">' + hlEx(w, w.ex) + '</div><div class="zh">' + esc(w.exZh) + '</div>' + (w.exAttr ? '<div class="tiny sub mt8">例句：Tatoeba CC-BY 2.0 FR · ' + esc(w.exAttr) + '</div>' : '') + '</div>' : '<div class="fc-ex"><div class="zh sub">该词暂无例句</div></div>';
}
function rateRowHtml() {
  return '<div class="rate-row"><button class="rate-forgot" data-rate="forgot">不认识</button>' +
    '<button class="rate-fuzzy" data-rate="fuzzy">模糊</button>' +
    '<button class="rate-know" data-rate="know">认识</button></div>';
}
function bindRate() { document.querySelectorAll('[data-rate]').forEach(b => b.onclick = () => applyRate(b.dataset.rate)); }
function flip() {
  const s = session; if (!s || s.flipped || s.lock) return;
  s.flipped = true;
  $('#fc').classList.add('flipped');
  $('#rateArea').innerHTML = rateRowHtml();
  bindRate();
  if (S.settings.autoSpeak) playWord(WMAP[s.ids[s.i]].word);
}
function applyRate(r) {
  const s = session; if (!s || !s.flipped || s.lock) return;
  s.lock = true;
  const t = today(), word = s.ids[s.i];
  const p = ensureEntry(word, t);
  pushLog(S, word, p.iv, r, t);
  rateEntry(p, r, t);
  if (r === 'forgot') {
    S.wrong[word] = (S.wrong[word] || 0) + 1;
    if (shouldRelearn(s, word)) { requeueWord(s, word); toast('稍后本组末尾再学一次'); }
  }
  if (s.mode === 'wrong' && r === 'know') delete S.wrong[word];
  if (s.mode === 'learn') { if (p.rc === 1) markLearned(t); bumpActivity(t, 'l'); } else bumpActivity(t, 'r');
  s.results[r]++;
  save(); refreshReviewBadge();
  $('#fc').classList.add('out');
  setTimeout(() => {
    s.i++; s.flipped = false; s.lock = false;
    if (s.i >= s.ids.length) renderSessionDone(); else renderCard();
  }, 150);
}
function skipCard() {
  const s = session; if (!s || s.lock) return;
  const id = s.ids.splice(s.i, 1)[0];
  s.ids.push(id);
  if (s.ids.length <= 1) { toast('只剩这一张了'); return; }
  s.flipped = false; renderCard();
}
function renderSessionDone() {
  const s = session, r = s.results, t = today(), c = countsSel();
  const remain = Math.max(0, S.settings.goal - learnedToday());
  const title = { learn: '本轮新词学完', review: '本轮复习完成', wrong: '错词过完一轮' }[s.mode];
  let btns = '<button class="btn line" data-go="select">回选词</button>';
  if (c.due > 0) btns = '<button class="btn primary" data-go="review">去复习 · ' + c.due + '</button>' + btns;
  else if (s.mode !== 'learn' && remain > 0) btns = '<button class="btn primary" data-go="learn">学新词 · ' + remain + '</button>' + btns;
  else if (s.mode === 'learn' && remain > 0) btns = '<button class="btn primary" id="againLearn">再学一轮</button>' + btns;
  $('#view').innerHTML = '<div class="center-box"><div class="big-ico">✓</div><h2>' + title + '</h2>' +
    '<p>本轮共 ' + s.ids.length + ' 词</p>' +
    '<div class="stat-line"><span><b>' + r.know + '</b>认识</span><span><b>' + r.fuzzy + '</b>模糊</span><span><b>' + r.forgot + '</b>不认识</span></div>' +
    '<div class="row" style="justify-content:center;flex-wrap:wrap">' + btns + '</div></div>';
  $('#view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => nav(b.dataset.go));
  const again = $('#againLearn');
  if (again) again.onclick = () => { session = null; renderLearn(); };
  session = null;
}

// ===== 测试 =====
function renderTest() {
  if (test) { renderQuestion(); return; }
  const c = countsSel();
  const defType = S.settings.mode === 'zh2en' ? 'sp' : 'mc';
  $('#view').innerHTML =
    '<div class="small sub" style="margin-bottom:10px">当前规划词书 · 已学 ' + c.learned + ' 词 · 错词 ' + c.wrong + '</div>' +
    '<div class="card"><div class="between"><div><div style="font-weight:700;font-size:17px">英译中 · 四选一</div>' +
    '<div class="small sub mt8">看单词选释义' + (defType === 'mc' ? '（当前模式默认）' : '') + '</div></div><button class="btn primary sm" id="tMc">开始</button></div></div>' +
    '<div class="card mt12"><div class="between"><div><div style="font-weight:700;font-size:17px">中译英 · 拼写</div>' +
    '<div class="small sub mt8">看释义拼单词，可提示首字母' + (defType === 'sp' ? '（当前模式默认）' : '') + '</div></div><button class="btn primary sm" id="tSp">开始</button></div></div>' +
    '<div class="card mt12"><div class="between"><div><div style="font-weight:700;font-size:17px">错词本</div>' +
    '<div class="small sub mt8">收录 ' + c.wrong + ' 词，答对自动移出</div></div>' +
    '<button class="btn ghost sm" id="tWrong"' + (c.wrong ? '' : ' disabled style="opacity:.45"') + '>过一遍</button></div></div>' +
    '<p class="tiny sub mt16" style="text-align:center">答错自动收入错词本 · 测试不改变复习间隔</p>';
  $('#tMc').onclick = () => buildTest('mc');
  $('#tSp').onclick = () => buildTest('sp');
  $('#tWrong').onclick = () => nav('wrong');
}
function buildTest(type) {
  const ws = selectedSet(S);
  let pool = Object.keys(S.progress).filter(w => ws.has(w));
  if (pool.length < 10) {
    const extra = shuffle(WORDS.filter(w => ws.has(w.word) && !S.progress[w.word]).map(w => w.word));
    pool = pool.concat(extra.slice(0, 10 - pool.length));
  }
  const ids = shuffle(pool).slice(0, 10);
  const qs = ids.map(word => {
    const w = WMAP[word];
    if (type === 'mc') {
      const distract = shuffle(WORDS.filter(x => x.word !== word && x.meaning !== w.meaning)).slice(0, 3).map(x => x.meaning);
      return { id: word, options: shuffle([w.meaning].concat(distract)), answer: w.meaning };
    }
    return { id: word, answer: w.word };
  });
  test = { type, qs, i: 0, score: 0, wrongList: [], answered: false };
  renderQuestion();
}
function renderQuestion() {
  const q = test.qs[test.i], w = WMAP[q.id], ac = S.settings.accent;
  const head = '<div class="sess-head"><span class="badge acc">' + (test.type === 'mc' ? '英译中' : '拼写') + '</span>' +
    '<span class="cnt">' + (test.i + 1) + ' / ' + test.qs.length + ' · 得分 ' + test.score + '</span>' +
    '<button class="btn line sm" id="tExit">退出</button></div><div class="pbar"><i style="width:' + (test.i / test.qs.length * 100) + '%"></i></div>';
  let body;
  if (test.type === 'mc') {
    body = '<div class="q-prompt mt16"><div class="fc-word">' + esc(w.word) + '</div><div class="fc-phon">' + esc(phonFor(w, ac)) + '</div>' +
      '<button class="spk" id="qSpk">' + SPK_SVG + '</button></div>' +
      '<div class="small sub mt16">选出正确释义：</div><div id="opts">' +
      q.options.map((o, i) => '<button class="opt" data-opt="' + i + '"><span class="tag">' + 'ABCD'[i] + '</span>' + esc(o) + '</button>').join('') + '</div>' +
      '<div id="qNext"></div>';
  } else {
    body = '<div class="q-prompt mt16"><div class="q-mean"><span class="fc-pos">' + esc(w.pos) + '</span>' + esc(w.meaning) + '</div>' +
      '<div class="fc-phon mt8">' + esc(phonFor(w, ac)) + '</div></div>' +
      '<div class="mt16"><input id="spellIn" class="spell-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="拼写单词"></div>' +
      '<div class="row mt12"><button class="btn line sm" id="hintBtn">提示首字母</button><button class="btn primary grow" id="spellOk">提交</button></div>' +
      '<div id="qNext"></div>';
  }
  $('#view').innerHTML = head + body;
  $('#tExit').onclick = () => { test = null; renderTest(); };
  if (test.type === 'mc') {
    $('#qSpk').onclick = () => playWord(w.word);
    if (S.settings.autoSpeak) playWord(w.word);
    document.querySelectorAll('[data-opt]').forEach(b => b.onclick = () => answerMc(+b.dataset.opt));
  } else {
    const inp = $('#spellIn');
    setTimeout(() => inp.focus(), 60);
    $('#hintBtn').onclick = () => { inp.placeholder = w.word[0] + ' ' + '_ '.repeat(w.word.length - 1).trim(); toast('首字母：' + w.word[0] + '（共 ' + w.word.length + ' 个字母）'); };
    $('#spellOk').onclick = answerSpell;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); test.answered ? nextQuestion() : answerSpell(); } });
  }
}
function judge(correct, q, w) {
  test.answered = true;
  bumpActivity(today(), 't');
  if (correct) { test.score++; delete S.wrong[q.id]; }
  else {
    test.wrongList.push(q.id);
    S.wrong[q.id] = (S.wrong[q.id] || 0) + 1;
    const p = S.progress[q.id];
    if (p) { p.wc++; p.ease = Math.max(1.3, +(p.ease - 0.1).toFixed(2)); }
  }
  save(); refreshReviewBadge();
  $('#qNext').innerHTML = '<div class="answer-line ' + (correct ? 'ok' : 'no') + '">' +
    (correct ? '✓ 回答正确' : '✗ 正确答案：' + esc(test.type === 'mc' ? w.meaning : w.word)) + '</div>' +
    '<button class="btn primary block mt12" id="nextQ">' + (test.i + 1 >= test.qs.length ? '查看成绩' : '下一题') + '</button>';
  $('#nextQ').onclick = nextQuestion;
  $('#nextQ').focus();
}
function answerMc(idx) {
  if (test.answered) return;
  const q = test.qs[test.i], w = WMAP[q.id];
  const correct = q.options[idx] === q.answer;
  document.querySelectorAll('[data-opt]').forEach(b => {
    const i = +b.dataset.opt;
    b.disabled = true;
    if (q.options[i] === q.answer) b.classList.add('correct');
    else if (i === idx) b.classList.add('wrongpick');
    else b.classList.add('dim');
  });
  judge(correct, q, w);
}
function answerSpell() {
  if (test.answered) return;
  const q = test.qs[test.i], w = WMAP[q.id];
  const val = ($('#spellIn').value || '').trim().toLowerCase();
  if (!val) { toast('先拼出单词再提交'); return; }
  $('#spellIn').disabled = true;
  $('#spellOk').disabled = true; $('#spellOk').style.opacity = .5;
  $('#hintBtn').disabled = true;
  judge(val === w.word.toLowerCase(), q, w);
}
function nextQuestion() {
  test.i++; test.answered = false;
  if (test.i >= test.qs.length) renderTestDone(); else renderQuestion();
}
function renderTestDone() {
  const score = test.score, n = test.qs.length, wl = test.wrongList;
  const list = wl.length ? '<div class="wlist mt16">' + wl.map(word => {
    const w = WMAP[word];
    return '<div class="wrow" data-w="' + esc(word) + '"><div class="grow"><div class="w">' + esc(w.word) + ' <span class="ph">' + esc(phonFor(w, S.settings.accent)) + '</span></div><div class="m">' + esc(w.meaning) + '</div></div><span class="st badge red">答错</span></div>';
  }).join('') + '</div>' : '';
  $('#view').innerHTML = '<div class="center-box" style="padding-bottom:12px"><div class="big-ico">' + (score >= 8 ? '🏆' : score >= 6 ? '👍' : '💪') + '</div>' +
    '<h2>' + score + ' / ' + n + '</h2><p>' + (score >= 8 ? '非常好，保持！' : score >= 6 ? '不错，错词已收入错词本。' : '别灰心，错词已收入错词本，过一遍再测。') + '</p>' +
    '<div class="row mt16" style="justify-content:center;flex-wrap:wrap"><button class="btn primary" id="reTest">再来一组</button>' +
    (wl.length ? '<button class="btn ghost" data-go="wrong">过错词</button>' : '') +
    '<button class="btn line" data-go="select">回选词</button></div></div>' + list;
  const type = test.type;
  test = null;
  $('#reTest').onclick = () => buildTest(type);
  $('#view').querySelectorAll('[data-go]').forEach(b => b.onclick = () => nav(b.dataset.go));
  $('#view').querySelectorAll('[data-w]').forEach(r => r.onclick = () => openWordDetail(r.dataset.w));
}

// ===== 词库 =====
function wordState(word) {
  const p = S.progress[word];
  if (!p) return { key: 'fresh', label: '未学', cls: 'gray' };
  if (p.st === 'mastered') return { key: 'mastered', label: '熟知', cls: 'acc' };
  if (p.due && p.due <= today()) return { key: 'due', label: '待复习', cls: 'amber' };
  return { key: 'normal', label: '一般', cls: 'amber' };
}
function renderLibrary() {
  const filters = [['all', '全部'], ['f1', '高频'], ['f2', '核心'], ['f3', '常考'], ['fresh', '未学'], ['normal', '学习中'], ['due', '待复习'], ['mastered', '熟知'], ['wrong', '错词']];
  if (libFilter === 'known') libFilter = 'mastered';
  $('#view').innerHTML =
    '<input id="libSearch" class="search" placeholder="搜索单词或中文释义…" value="' + esc(libQuery) + '">' +
    '<div class="chips"><button class="chip' + (libScope === 'sel' ? ' on' : '') + '" data-scope="sel">已选词书</button><button class="chip' + (libScope === 'all' ? ' on' : '') + '" data-scope="all">全部书</button>' +
    filters.map(f => '<button class="chip' + (libFilter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>').join('') + '</div>' +
    '<div id="wlist"></div><div class="tiny sub mt12" id="libCount" style="text-align:center"></div>';
  const inp = $('#libSearch');
  inp.addEventListener('input', () => { libQuery = inp.value; libPage = 1; renderLibList(); });
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    libFilter = b.dataset.f; libPage = 1;
    document.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === libFilter));
    renderLibList();
  });
  document.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => {
    libScope = b.dataset.scope; libPage = 1;
    document.querySelectorAll('[data-scope]').forEach(x => x.classList.toggle('on', x.dataset.scope === libScope));
    renderLibList();
  });
  renderLibList();
}
function renderLibList() {
  const q = libQuery.trim().toLowerCase(), ws = selectedSet(S);
  const list = WORDS.filter(w => {
    if (libScope === 'sel' && !ws.has(w.word)) return false;
    if (q && !w.word.toLowerCase().includes(q) && !w.meaning.toLowerCase().includes(q)) return false;
    if (libFilter === 'all') return true;
    if (['f1', 'f2', 'f3'].includes(libFilter)) return w.freq === +libFilter[1];
    if (libFilter === 'wrong') return !!S.wrong[w.word];
    return wordState(w.word).key === libFilter;
  });
  const shown = list.slice(0, libPage * LIB_PAGE);
  $('#libCount').textContent = '共 ' + list.length + ' 词 · 已显示 ' + shown.length;
  if (!list.length) { $('#wlist').innerHTML = '<div class="empty">没有匹配的词</div>'; return; }
  $('#wlist').innerHTML = '<div class="wlist">' + shown.map(w => {
    const st = wordState(w.word);
    return '<div class="wrow" data-w="' + esc(w.word) + '"><div class="grow" style="min-width:0"><div class="w">' + esc(w.word) + ' <span class="ph">' + esc(phonFor(w, S.settings.accent)) + '</span>' + (w.collins ? ' <span class="stars">★' + w.collins + '</span>' : '') + '</div>' +
      '<div class="m">' + esc(w.pos + ' ' + w.meaning) + '</div></div><span class="st badge ' + st.cls + '">' + st.label + '</span></div>';
  }).join('') + '</div>' +
  (shown.length < list.length ? '<button class="btn line block mt12" id="libMore">加载更多（还有 ' + (list.length - shown.length) + ' 词）</button>' : '');
  document.querySelectorAll('#wlist [data-w]').forEach(r => r.onclick = () => openWordDetail(r.dataset.w));
  const more = $('#libMore');
  if (more) more.onclick = () => { libPage++; renderLibList(); };
}
function openWordDetail(word) {
  const w = WMAP[word], p = S.progress[word], st = wordState(word);
  const books = w.b.map(id => '《' + bookName(id) + '》').join(' ');
  openModal(
    '<div class="row"><div class="fc-word grow" style="font-size:30px">' + esc(w.word) + '</div>' +
    '<button class="spk inline" id="dSpk">' + SPK_SVG + '</button></div>' +
    '<div class="fc-phon">英 ' + esc(w.phUK || '—') + ' · 美 ' + esc(w.phUS || '—') + '</div>' +
    '<div class="mt8"><span class="badge ' + st.cls + '">' + st.label + '</span> <span class="badge gray">' + FREQ_TAG[w.freq] + '</span>' +
    (w.collins ? ' <span class="badge amber">柯林斯 ★' + w.collins + '</span>' : '') + (w.oxford ? ' <span class="badge acc">牛津3000</span>' : '') + '</div>' +
    examTagsHtml(word, 8) +
    '<div class="fc-mean" style="font-size:17px"><span class="fc-pos">' + esc(w.pos) + '</span>' + esc(w.meaning) + '</div>' +
    exBlock(w) + enrichHtml(word) +
    '<div class="tiny sub mt12">收录：' + esc(books) + (w.frq ? ' · 词频序 ' + w.frq : '') + '</div>' +
    (p ? '<div class="tiny sub mt8">复习 ' + p.rc + ' 次 · 下次复习 ' + (p.st === 'mastered' ? '已掌握，不再推送' : (p.due || '—')) + '</div>' : '') +
    '<div class="row mt16" style="flex-wrap:wrap"><button class="btn ghost sm" id="dMaster">标为已掌握</button>' +
    '<button class="btn line sm" id="dReset">重置该词</button><button class="btn line sm grow" id="dClose">关闭</button></div>',
    root => {
      root.querySelector('#dSpk').onclick = () => playWord(w.word);
      bindFam(root);
      root.querySelector('#dClose').onclick = closeModal;
      root.querySelector('#dMaster').onclick = () => {
        const e = ensureEntry(word, today()); e.st = 'mastered'; e.due = ''; save();
        closeModal(); toast('已标记为掌握'); if (current === 'library') renderLibList();
      };
      root.querySelector('#dReset').onclick = () => {
        delete S.progress[word]; delete S.wrong[word]; save();
        closeModal(); toast('该词进度已重置'); if (current === 'library') renderLibList();
      };
    });
}

// ===== 统计 =====
function renderStats() {
  const c = countsSel(), st = streakDays();
  let totalLearned = 0, totalMastered = 0;
  for (const w in S.progress) { totalLearned++; if (S.progress[w].st === 'mastered') totalMastered++; }
  let totalActs = 0; for (const d in S.activity) { const a = S.activity[d]; totalActs += a.l + a.r + a.t; }
  const tabs = [['curve', '遗忘曲线'], ['habit', '学习情况'], ['hold', '记忆持久度']];
  $('#view').innerHTML =
    '<div class="subtabs">' + tabs.map(t => '<button class="subtab' + (statsTab === t[0] ? ' on' : '') + '" data-stats="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
    (statsTab === 'curve' ? curvePanel(c) : statsTab === 'habit' ? habitPanel(c, st, totalLearned, totalMastered, totalActs) : holdPanel());
  document.querySelectorAll('[data-stats]').forEach(b => b.onclick = () => { statsTab = b.dataset.stats; renderStats(); });
  if (statsTab === 'curve') bindCurve();
}
function curvePanel(c) {
  const labels = ['今天', '明天', '后天', '3天后', '4天后', '5天后', '6天后', '7天后', '8天后', '9天后', '10天后', '11天后'];
  const std = [100, 34, 28, 27, 26, 25, 25, 24, 24, 24, 24, 24];
  const W = 320, H = 200, P = 26;
  const x = i => P + i * (W - P * 2) / 11;
  const y = v => H - P - v / 100 * (H - P * 2);
  const grid = [0, 25, 50, 75, 100].map(g => '<line x1="' + P + '" y1="' + y(g) + '" x2="' + (W - P) + '" y2="' + y(g) + '" stroke="var(--line)" stroke-dasharray="3 4"/><text x="' + (P - 6) + '" y="' + (y(g) + 4) + '" text-anchor="end" font-size="9" fill="var(--sub)">' + g + '%</text>').join('');
  const pts = std.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ');
  const dots = std.map((v, i) => '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="2.5" fill="var(--acc)"/>').join('');
  // 横轴抽稀：只标 0/1/3/5/7/9/11
  const xl = [0, 1, 3, 5, 7, 9, 11].map(i => '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" fill="var(--sub)">' + esc(labels[i]) + '</text>').join('');
  // 本应用复习点标记：1 / 3 / 9 天
  const marks = [1, 3, 9].map(i => '<line x1="' + x(i) + '" y1="' + (P - 8) + '" x2="' + x(i) + '" y2="' + (H - P) + '" stroke="var(--sub)" stroke-width="0.7" stroke-dasharray="2 4" opacity="0.55"/><text x="' + x(i) + '" y="' + (P - 12) + '" text-anchor="middle" font-size="8" fill="var(--sub)">复习</text>').join('');
  const rc = retentionCurve(S.log);
  const enough = !!rc.points;
  let mine = '', mineDots = '', area = '', legendMine = '';
  if (enough) {
    const mp = rc.points.map(p => x(p.x).toFixed(1) + ',' + y(p.y).toFixed(1)).join(' ');
    area = '<polygon points="' + x(rc.points[0].x).toFixed(1) + ',' + y(0).toFixed(1) + ' ' + mp + ' ' + x(rc.points[rc.points.length - 1].x).toFixed(1) + ',' + y(0).toFixed(1) + '" fill="var(--curve-me)" opacity="0.08"/>';
    mine = '<polyline points="' + mp + '" fill="none" stroke="var(--curve-me)" stroke-width="2.5" stroke-linejoin="round"/>';
    mineDots = rc.points.map(p => '<circle class="cv-dot" data-cx="' + x(p.x).toFixed(1) + '" data-cy="' + y(p.y).toFixed(1) + '" data-x="' + p.x + '" data-y="' + p.y + '" data-n="' + p.n + '" cx="' + x(p.x) + '" cy="' + y(p.y) + '" r="4.5" fill="var(--curve-me)" stroke="var(--card)" stroke-width="1.5"/>').join('');
    legendMine = '<span class="legend-line"><i style="background:var(--curve-me)"></i>你的曲线（实测）</span>';
  } else {
    mine = '<polyline points="' + pts + '" fill="none" stroke="var(--sub)" stroke-width="1.6" stroke-dasharray="5 5" opacity="0.6"/>' +
      '<text x="' + (W / 2) + '" y="' + (y(62)) + '" text-anchor="middle" font-size="9" fill="var(--sub)">个人曲线示意 · 复习样本 ' + rc.n + '/' + CURVE_MIN_SAMPLES + '</text>';
    legendMine = '<span class="legend-line"><i style="background:transparent;height:0;border-top:2px dashed var(--sub);border-radius:0"></i>你的曲线（示意）</span>';
  }
  const pct = Math.min(100, Math.round(rc.n / CURVE_MIN_SAMPLES * 100));
  return '<div class="card mt12">' +
    '<div class="between"><div style="font-weight:700">遗忘曲线</div><span class="badge ' + (enough ? 'acc' : 'gray') + '">复习样本 ' + rc.n + (enough ? '' : '/' + CURVE_MIN_SAMPLES) + '</span></div>' +
    (enough ? '' : '<div class="pbar mt8"><i style="width:' + pct + '%"></i></div>') +
    '<div class="curve-wrap"><svg viewBox="0 0 ' + W + ' ' + H + '" class="curve-svg" role="img" aria-label="遗忘曲线图">' + grid + marks + area +
    '<polyline points="' + pts + '" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round" opacity="' + (enough ? '0.85' : '1') + '"/>' + dots + mine + mineDots + xl + '</svg>' +
    '<div id="curveTip" class="curve-tip" hidden></div></div>' +
    '<div class="row mt12" style="gap:16px;font-size:12px;flex-wrap:wrap"><span class="legend-line"><i style="background:var(--acc)"></i>艾宾浩斯标准曲线</span>' + legendMine + '</div>' +
    '<p class="small sub mt12">' + (enough
      ? '个人曲线由你的复习评分统计（认识 1 · 模糊 0.5），点按圆点可读数；虚线为本应用 1/3/9 天复习点。'
      : '完成 ' + CURVE_MIN_SAMPLES + ' 次到期复习后生成你的实测曲线；当前虚线为占位示意，先按标准曲线安排复习。') + '</p></div>';
}
function bindCurve() {
  const wrap = document.querySelector('.curve-wrap');
  if (!wrap) return;
  const tip = wrap.querySelector('#curveTip');
  const svg = wrap.querySelector('svg');
  const W = 320, H = 200;
  wrap.querySelectorAll('.cv-dot').forEach(dot => dot.addEventListener('click', ev => {
    ev.stopPropagation();
    const d = dot.dataset;
    const day = +d.x === 0 ? '今天' : (+d.x % 1 ? (+d.x).toFixed(1) : d.x) + ' 天后';
    tip.textContent = day + ' · 保留率 ' + d.y + '% · ' + d.n + ' 次';
    tip.style.left = (+d.cx / W * 100) + '%';
    tip.style.top = (+d.cy / H * 100) + '%';
    tip.hidden = false;
  }));
  svg.addEventListener('click', ev => { if (!ev.target.classList.contains('cv-dot')) tip.hidden = true; });
}
function habitPanel(c, st, totalLearned, totalMastered, totalActs) {
  const days = []; for (let i = 6; i >= 0; i--) days.push(addDays(today(), -i));
  const vals = days.map(d => { const a = S.activity[d]; return a ? a.l + a.r + a.t : 0; });
  const mx = Math.max(1, ...vals);
  const bars = days.map((d, i) => '<div class="b"><i style="height:' + Math.max(3, vals[i] / mx * 88) + 'px"></i><span>' + (+d.slice(5, 7)) + '/' + (+d.slice(8)) + '</span></div>').join('');
  const heatDays = []; for (let i = 83; i >= 0; i--) heatDays.push(addDays(today(), -i));
  const heat = heatDays.map(d => {
    const a = S.activity[d], n = a ? a.l + a.r + a.t : 0;
    const lv = n === 0 ? '' : n < 5 ? 'l1' : n < 15 ? 'l2' : 'l3';
    return '<i class="' + lv + '" title="' + d + ' · ' + n + ' 次"></i>';
  }).join('');
  const perBook = BOOKS.map(b => { const x = countsBook(b.id); return '<div class="set-row"><div><div class="t" style="font-size:14px">' + esc(b.name) + '</div><div class="d">已学 ' + x.learned + ' / ' + x.total + ' · 掌握 ' + x.mastered + ' · 待复习 ' + x.due + '</div></div><div class="pbar grow" style="max-width:120px"><i style="width:' + (x.total ? x.learned / x.total * 100 : 0) + '%"></i></div></div>'; }).join('');
  return '<div class="tiles mt12">' +
    '<div class="tile"><div class="num">' + c.learned + '<span class="sub" style="font-size:14px;font-weight:500"> / ' + c.total + '</span></div><div class="lbl">已学</div></div>' +
    '<div class="tile"><div class="num">' + c.mastered + '</div><div class="lbl">已掌握</div></div>' +
    '<div class="tile"><div class="num">' + c.due + '</div><div class="lbl">待复习</div></div>' +
    '<div class="tile"><div class="num">' + c.wrong + '</div><div class="lbl">错词</div></div></div>' +
    '<div class="card mt12"><div class="between"><div style="font-weight:700">连续打卡</div><span class="badge acc">' + st + ' 天</span></div>' +
    '<div class="tiny sub mt8">全部词书累计：已学 ' + totalLearned + ' · 掌握 ' + totalMastered + ' · 学习 ' + totalActs + ' 次</div></div>' +
    '<div class="card mt12"><div style="font-weight:700">分书进度</div>' + perBook + '</div>' +
    '<div class="card mt12"><div style="font-weight:700">近 7 日学习量</div><div class="bars">' + bars + '</div></div>' +
    '<div class="card mt12"><div style="font-weight:700">近 12 周热力图</div><div class="heat mt12">' + heat + '</div>' +
    '<div class="legend">少 <i style="background:var(--line)"></i><i style="background:var(--acc-soft)"></i><i style="background:color-mix(in srgb,var(--acc) 55%,var(--card))"></i><i style="background:var(--acc)"></i> 多</div></div>';
}
function holdPanel() {
  return '<div class="center-box mt12"><div class="big-ico">🗂️</div><h2>记忆持久度</h2>' +
    '<p>按「熟知 / 一般 / 不熟」分层统计留存率与遗忘风险，将在后续版本上线。</p></div>';
}

// ===== 我的（设置） =====
function applyDark() { document.documentElement.dataset.dark = S.settings.dark ? '1' : ''; }
function renderMe() {
  const g = S.settings.goal, ac = S.settings.accent, mode = S.settings.mode;
  $('#view').innerHTML =
    '<div class="card"><div style="font-weight:700">每日新词目标</div>' +
    '<div class="goal-chips mt12">' + [10, 20, 30, 50].map(n => '<button class="chip' + (g === n ? ' on' : '') + '" data-goal="' + n + '">' + n + ' 词</button>').join('') + '</div>' +
    '<div class="row mt12"><input id="goalCustom" class="num-input" type="number" min="5" max="200" value="' + g + '"><button class="btn ghost sm" id="goalApply">应用自定义</button><span class="tiny sub">范围 5–200</span></div></div>' +
    '<div class="card mt12">' +
    '<div class="set-row"><div><div class="t">记忆模式</div><div class="d">英中：看词选义；中英：看义拼写</div></div>' +
    '<div class="goal-chips"><button class="chip' + (mode === 'en2zh' ? ' on' : '') + '" data-mode="en2zh">英中</button><button class="chip' + (mode === 'zh2en' ? ' on' : '') + '" data-mode="zh2en">中英</button></div></div>' +
    '<div class="set-row"><div><div class="t">发音口音</div><div class="d">词典发音 / 神经语音均按此口音播放</div></div>' +
    '<div class="goal-chips"><button class="chip' + (ac === 'us' ? ' on' : '') + '" data-ac="us">美音</button><button class="chip' + (ac === 'uk' ? ' on' : '') + '" data-ac="uk">英音</button></div></div>' +
    '<div class="set-row"><div><div class="t">翻面自动发音</div><div class="d">翻到背面时朗读单词</div></div><button class="switch' + (S.settings.autoSpeak ? ' on' : '') + '" id="swSpeak" aria-label="自动发音"></button></div>' +
    '<div class="set-row"><div><div class="t">深色模式</div><div class="d">夜间背词更护眼</div></div><button class="switch' + (S.settings.dark ? ' on' : '') + '" id="swDark" aria-label="深色模式"></button></div></div>' +
    '<div class="card mt12"><div style="font-weight:700">数据备份</div>' +
    '<div class="set-row"><div><div class="t">导出进度</div><div class="d">JSON 文件，含进度 / 设置 / 打卡记录</div></div><button class="btn ghost sm" id="btnExport">导出</button></div>' +
    '<div class="set-row"><div><div class="t">导入进度</div><div class="d">支持 v1 / v2 / v3 备份，覆盖当前进度</div></div><button class="btn line sm" id="btnImport">导入</button></div>' +
    '<div class="set-row"><div><div class="t">清空全部进度</div><div class="d">不可恢复，建议先导出备份</div></div><button class="btn danger sm" id="btnClear">清空</button></div>' +
    '<input type="file" id="importFile" accept=".json,application/json" style="display:none"></div>' +
    '<div class="card mt12"><div style="font-weight:700">关于与数据来源</div>' +
    '<p class="small sub" style="margin:8px 0 0">四本词库书：核心 800 / 大纲全量 / 柯林斯高频 / 六级衔接，★ 主书新词优先。记忆调度：三档自评 + SM-2 式间隔重复（间隔 × 个人难度系数，约 1→3→9→27→81 天），评「不认识」的词当组末尾重学，连续认识且间隔 ≥30 天判为掌握。复习评分在本机记录日志（上限 2000 条），积累 30 次后生成个人遗忘曲线。发音链路：预生成神经语音 → 有道词典发音 → 浏览器 TTS 自动降级。</p>' +
    '<p class="small sub" style="margin:8px 0 0">词表与词频 / 柯林斯星级 / 牛津标记 / 义项 / 英英释义 / 词形变化：ECDICT（Copyright skywind3000，MIT 许可）。<br>词根·词缀与关联词：DictionaryByGPT4（Ceelog，CC-BY-SA-4.0，GPT-4 生成，已人工抽查审核，仅供参考）。<br>例句：核心书为人工编写；其余匹配自 Tatoeba 中英句对（CC-BY 2.0 FR，来源 tatoeba.org / manythings.org，逐句署名见词条详情）。<br>所有学习数据仅存于本机浏览器，不上传任何服务器。</p>' +
    '<div class="mt12"><button class="btn line sm" id="btnSelftest">运行自检</button></div></div>';
  document.querySelectorAll('[data-goal]').forEach(b => b.onclick = () => { S.settings.goal = +b.dataset.goal; save(); toast('每日目标：' + b.dataset.goal + ' 词'); renderMe(); });
  $('#goalApply').onclick = () => {
    const v = Math.round(+$('#goalCustom').value);
    if (!v || v < 5 || v > 200) { toast('请输入 5–200 之间的数字'); return; }
    S.settings.goal = v; save(); toast('每日目标：' + v + ' 词'); renderMe();
  };
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.settings.mode = b.dataset.mode; save(); toast('记忆模式：' + MODE_LABEL[b.dataset.mode]); renderMe(); });
  document.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => { S.settings.accent = b.dataset.ac; save(); toast('口音：' + (b.dataset.ac === 'us' ? '美音' : '英音')); renderMe(); });
  $('#swSpeak').onclick = () => { S.settings.autoSpeak = !S.settings.autoSpeak; save(); renderMe(); };
  $('#swDark').onclick = () => { S.settings.dark = !S.settings.dark; save(); applyDark(); renderMe(); };
  $('#btnExport').onclick = exportData;
  $('#btnImport').onclick = () => $('#importFile').click();
  $('#importFile').addEventListener('change', importData);
  $('#btnClear').onclick = () => confirmBox('清空全部进度？', '学习记录、错词本与打卡将全部删除，且不可恢复。建议先导出备份。', '确认清空', true, () => {
    S = defaultState(); save(); applyDark(); toast('已清空，重新开始'); renderMe();
  });
  $('#btnSelftest').onclick = () => nav('selftest');
}
function exportData() {
  const payload = Object.assign({ exportDate: today(), app: 'cet4-words' }, S);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'cet4-progress-' + today().replace(/-/g, '') + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('已导出备份文件');
}
function importData(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    let obj;
    try { obj = JSON.parse(reader.result); } catch (err) { toast('文件不是合法 JSON'); return; }
    if (!obj || (obj.v !== 1 && obj.v !== 2 && obj.v !== 3) || typeof obj.progress !== 'object') { toast('备份格式不正确'); return; }
    const n = Object.keys(obj.progress).length;
    confirmBox('导入并覆盖当前进度？', '备份日期：' + (obj.exportDate || '未知') + '（v' + obj.v + '），含 ' + n + ' 条学习记录。', '导入', false, () => {
      S = obj.v === 1 ? migrateV1(obj) : Object.assign(defaultState(), obj, { v: 3, settings: Object.assign(defaultState().settings, obj.settings || {}) });
      if (!Array.isArray(S.settings.selectedBooks) || !S.settings.selectedBooks.length) S.settings.selectedBooks = [1, 2, 3, 4];
      S.settings.mainBook = nextMainBook(S.settings.selectedBooks, S.settings.mainBook);
      if (!Array.isArray(S.log)) S.log = []; else S.log = S.log.slice(-2000);
      save(); applyDark(); toast('导入成功'); route();
    });
  };
  reader.readAsText(f, 'utf-8');
}

// ===== 自检 =====
function selfTests() {
  const T = []; const ok = (name, cond) => T.push({ name, pass: !!cond });
  const t = '2026-11-22';
  ok('词库规模 > 4000 且词唯一', WORDS.length > 4000 && new Set(WORDS.map(w => w.word)).size === WORDS.length);
  ok('词条字段完整', WORDS.every(w => w.word && w.pos && w.meaning && w.b.length && [1, 2, 3].includes(w.freq)));
  ok('核心书 ⊂ 大纲书', WORDS.filter(w => w.b.includes(1)).every(w => w.b.includes(2)));
  ok('柯林斯书 ⊂ 大纲书', WORDS.filter(w => w.b.includes(3)).every(w => w.b.includes(2)));
  ok('六级衔接与大纲无交集', WORDS.filter(w => w.b.includes(4)).every(w => !w.b.includes(2)));
  ok('核心书 800 词', BSETS[1].size === 800);
  ok('v1 迁移映射覆盖 500 词', Object.keys(MIGRATE).length === 500 && Object.values(MIGRATE).every(w => WMAP[w]));
  ok('addDays 跨月/闰年/跨年', addDays('2026-11-30', 1) === '2026-12-01' && addDays('2028-02-28', 1) === '2028-02-29' && addDays('2026-12-31', 1) === '2027-01-01');
  let p = newEntry();
  rateEntry(p, 'know', t); ok('首次认识 → 间隔 1 天', p.iv === 1 && p.due === '2026-11-23');
  rateEntry(p, 'know', t); ok('第二次认识 → 间隔 3 天', p.iv === 3);
  rateEntry(p, 'know', t); ok('第三次认识 → 间隔 9 天', p.iv === 9);
  rateEntry(p, 'know', t); ok('ease 参与间隔计算（第4次=27而非23）', p.iv === 27 && p.ease === 3);
  rateEntry(p, 'know', t);
  ok('连续认识且间隔≥30 → 掌握', p.st === 'mastered' && p.iv >= 30);
  let q = newEntry(); rateEntry(q, 'know', t); rateEntry(q, 'forgot', t);
  ok('不认识 → 间隔重置 1 天', q.iv === 1 && q.due === '2026-11-23' && q.wc === 1);
  let e1 = newEntry(); for (let i = 0; i < 20; i++) rateEntry(e1, 'forgot', t);
  ok('ease 下限 1.3', e1.ease === 1.3);
  let e2 = newEntry(); for (let i = 0; i < 20; i++) rateEntry(e2, 'know', t);
  ok('ease 上限 3.0', e2.ease === 3);
  let f = newEntry(); rateEntry(f, 'know', t); rateEntry(f, 'know', t); const ivB = f.iv; rateEntry(f, 'fuzzy', t);
  ok('模糊 → 间隔不变、明天再来', f.iv === ivB && f.due === '2026-11-23');
  const st = defaultState(); st.settings.goal = 30;
  const b2words = WORDS.filter(w => w.b.includes(2)).slice(0, 100).map(w => w.word);
  b2words.forEach(w => st.progress[w] = { st: 'learning', ease: 2.5, iv: 1, due: '2026-11-21', rc: 1, wc: 0, sk: 0, first: t, last: 'know' });
  st.progress[b2words[0]].st = 'mastered'; st.progress[b2words[1]].due = '2026-12-01';
  const dq = dueIds(st, t);
  ok('到期队列排除已掌握与未到期', !dq.includes(b2words[0]) && !dq.includes(b2words[1]));
  ok('复习上限 = 目标 × 2.5', dq.length === 75);
  ok('到期队列只含已选词书词', dq.every(w => WMAP[w].b.some(b => st.settings.selectedBooks.includes(b))));
  const st2 = defaultState(); st2.settings.goal = 30;
  ok('新词队列按目标取量且限已选词书', newIds(st2, t).length === 30 && newIds(st2, t).every(w => WMAP[w].b.some(b => st2.settings.selectedBooks.includes(b))));
  st2.learned = { date: t, count: 30 };
  ok('学满目标后不再推新词', newIds(st2, t, 1).length === 0);
  ok('次日重置新词额度', newIds(st2, addDays(t, 1), 1).length === 30);
  ok('默认记忆模式为英中', defaultState().settings.mode === 'en2zh');
  ok('默认规划四本词书', defaultState().settings.selectedBooks.length === 4);
  ok('四态归类自洽', (() => { const c = countsBook(1); return c.known + c.normal + c.weak + c.fresh === c.total; })());
  ok('预计天数非负', estDays(countsBook(1)) >= 0);
  ok('口音 URL 映射', dictvoiceUrl('access', 'us').endsWith('type=2') && dictvoiceUrl('access', 'uk').endsWith('type=1'));
  ok('发音降级链顺序', (() => { const c = audioChain('zzz-not-in-map', 'us'); return c.length === 1 && c[0].includes('dictvoice'); })());
  ok('进度导出/导入往返一致', JSON.stringify(JSON.parse(JSON.stringify(st2))) === JSON.stringify(st2));
  ok('v1 迁移重键正确', (() => { const old = { v: 1, progress: { w0001: newEntry() }, wrong: { w0001: 2 }, settings: {}, activity: {}, learned: { date: '', count: 0 } }; const m = migrateV1(old); return m.progress['abandon'] && m.wrong['abandon'] === 2 && !m.progress['w0001']; })());
  // v3.1 词卡增强
  ok('增强数据覆盖全部词条', WORDS.every(w => ENRICH[w.word]));
  ok('义项结构合法', WORDS.every(w => { const s = ENRICH[w.word].s; return !s || (Array.isArray(s) && s.every(x => Array.isArray(x) && x.length === 2 && x[1])); }));
  ok('英英释义覆盖率 > 95%', WORDS.filter(w => (ENRICH[w.word].d || []).length).length / WORDS.length > 0.95);
  ok('词根解析覆盖率 > 80%', WORDS.filter(w => ENRICH[w.word].r).length / WORDS.length > 0.8);
  ok('abandon 词形变化正确', ENRICH['abandon'].f.p === 'abandoned' && ENRICH['abandon'].f.i === 'abandoning' && ENRICH['abandon'].f['3'] === 'abandons');
  ok('关联词均在词库内且非自身', Object.entries(ENRICH).every(([w, e]) => !e.fam || e.fam.every(x => WMAP[x] && x !== w)));
  ok('考试标签映射完整', Object.values(ENRICH).every(e => !e.t || e.t.every(k => TAG_LABEL[k])));
  ok('例句高亮命中目标词', (() => { const w = WORDS.find(x => x.ex && new RegExp('\\b' + x.word + '\\b', 'i').test(x.ex)); return w && hlEx(w, w.ex).includes('<b class="hl">'); })());
  ok('例句高亮不误伤前缀词', hlEx(WMAP['ability'], 'disability and ability').match(/<b class="hl">/g).length === 1);
  ok('词根文本长度受控', Object.values(ENRICH).every(e => (!e.r || e.r.length <= 262) && (!e.a || e.a.length <= 222)));
  // v3.2 主书 / 重学 / 日志 / 曲线 / 预测 / 数据清洗
  ok('默认状态含主书与复习日志', defaultState().settings.mainBook === 1 && Array.isArray(defaultState().log));
  ok('新词主书优先（默认核心800）', newIds(st2, addDays(t, 1)).every(w => WMAP[w].b.includes(1)));
  const st3 = defaultState(); st3.settings.mainBook = 4;
  ok('切换主书后新词全部来自主书', newIds(st3, t).length === 30 && newIds(st3, t).every(w => WMAP[w].b.includes(4)));
  ok('主书学完自动溢出到其他已选书', (() => { const s = defaultState(); s.settings.mainBook = 1; s.settings.goal = 200; for (const w of BSETS[1]) s.progress[w] = newEntry(); const ids = newIds(s, t); return ids.length === 200 && ids.every(w => !WMAP[w].b.includes(1)); })());
  ok('取消主书勾选后主书回退', nextMainBook([2, 3], 1) === 2 && nextMainBook([1, 2], 1) === 1);
  ok('失败词当组重学上限 2 次', (() => { const s = { ids: ['a'], relearn: {} }; const r1 = shouldRelearn(s, 'a'); requeueWord(s, 'a'); const r2 = shouldRelearn(s, 'a'); requeueWord(s, 'a'); const r3 = shouldRelearn(s, 'a'); return r1 && r2 && !r3 && s.ids.length === 3; })());
  ok('复习日志上限 2000 条', (() => { const s = { log: [] }; for (let i = 0; i < 2005; i++) pushLog(s, 'w', 1, 'know', t); return s.log.length === 2000; })());
  ok('曲线样本不足 → 无实测点', retentionCurve([{ w: 'a', d: t, iv: 1, r: 'know' }]).points === null);
  ok('曲线分桶保留率正确', (() => {
    const log = []; for (let i = 0; i < 30; i++) log.push({ w: 'w' + i, d: t, iv: 1, r: i < 15 ? 'know' : i < 25 ? 'fuzzy' : 'forgot' });
    const rc = retentionCurve(log);
    return rc.n === 30 && rc.points && rc.points[0].y === 100 && Math.abs(rc.points[1].y - 66.7) < 0.2;
  })());
  ok('曲线新词首评不计入样本', retentionCurve(Array.from({ length: 40 }, (_, i) => ({ w: 'w' + i, d: t, iv: 0, r: 'know' }))).n === 0);
  ok('完成日期预测有限且随目标提前', (() => { const a = defaultState(), b = defaultState(); b.settings.goal = 100; const fa = predictFinish(a, t), fb = predictFinish(b, t); return fa && fb && fa > t && fb < fa; })());
  ok('全部掌握 → 完成日期即今天', (() => { const s = defaultState(); for (const w of selectedSet(s)) s.progress[w] = { st: 'mastered', ease: 3, iv: 180, due: '', rc: 5, wc: 0, sk: 5, first: t, last: 'know' }; return predictFinish(s, t) === t; })());
  ok('例句译文无常见繁体字', (() => { const TRAD = '別給們說這來時後裡麼為學實發點聽見經開車馬鳥語話認識國寫讀變讓還進遠邊過問間陽陰隨隊際雙離電雲頭風飛體'; return WORDS.every(w => !w.exZh || ![...w.exZh].some(c => TRAD.includes(c))); })());
  ok('词库分页大小 50', LIB_PAGE === 50);
  return T;
}
function renderSelftest() {
  const T = selfTests();
  const pass = T.filter(x => x.pass).length;
  console.log('[selftest]', pass + '/' + T.length, T);
  $('#view').innerHTML = '<div class="between"><div style="font-weight:700;font-size:17px">功能自检</div>' +
    '<span class="badge ' + (pass === T.length ? 'acc' : 'red') + '">' + pass + ' / ' + T.length + ' 通过</span></div>' +
    T.map(x => '<div class="st-line ' + (x.pass ? 'pass' : 'fail') + '">' + (x.pass ? 'PASS' : 'FAIL') + ' · ' + esc(x.name) + '</div>').join('') +
    '<div class="mt16"><button class="btn line sm" id="stBack">返回我的</button></div>';
  $('#stBack').onclick = () => nav('me');
}

// ===== 键盘 =====
document.addEventListener('keydown', e => {
  if ($('#modalRoot').innerHTML) { if (e.key === 'Escape') closeModal(); return; }
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  if (!session) return;
  if (e.key === ' ') { e.preventDefault(); flip(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); skipCard(); }
  else if (session.flipped && ['1', '2', '3'].includes(e.key)) applyRate({ '1': 'know', '2': 'fuzzy', '3': 'forgot' }[e.key]);
});

// ===== 初始化 =====
document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => nav(b.dataset.nav));
window.addEventListener('beforeunload', save);
applyDark();
route();
