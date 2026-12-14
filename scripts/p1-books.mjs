import fs from 'node:fs';

const base = process.cwd();
const text = fs.readFileSync(base + '/data/ecdict.csv', 'utf8');

// ---- CSV 状态机解析（引号内可含逗号与换行） ----
function parseCSV(t) {
  const rows = []; let row = [], field = '', inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c === '"') { if (t[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}
const rows = parseCSV(text);
const head = rows[0];
const ix = {}; head.forEach((h, i) => ix[h] = i);
console.log('header:', head.join(','), 'rows:', rows.length - 1);

const POS_RE = /^(n|vt|vi|v|adj|adv|ad|prep|conj|pron|art|num|int|abbr|aux)\.\s*/i;
function cleanMeaning(tr) {
  const segs = [];
  for (const line of tr.split(/\\n|\n/)) {
    for (let s of line.split(/(?<![a-z])(?=(?:n|vt|vi|v|adj|adv|ad|prep|conj|pron|num|int|aux|abbr)\.)/i)) {
      s = s.replace(/\[[^\]]*\]/g, '').replace(POS_RE, '').replace(/^[；;，,\s]+|[；;，,\s]+$/g, '').trim();
      if (s) segs.push(s);
    }
  }
  let m = segs.slice(0, 2).join('；');
  if (m.length > 42) m = m.slice(0, 42) + '…';
  return m;
}
function posOf(e) {
  if (e.pos) return e.pos.replace(/\bad\./g, 'adv.');
  const tags = [...new Set((e.translation.match(/^(n|vt|vi|v|adj|adv|prep|conj|pron|num|int|aux)\./gim) || []).map(s => s.slice(0, -1).toLowerCase()))];
  return tags.slice(0, 3).join('/') || '—';
}
const entries = [];
for (let r = 1; r < rows.length; r++) {
  const w = rows[r];
  if (w.length < head.length) continue;
  const word = (w[ix.word] || '').trim();
  if (!/^[a-z]+(-[a-z]+)*$/.test(word)) continue;
  const tag = w[ix.tag] || '';
  if (!/\bcet4\b|\bcet6\b/.test(tag)) continue;
  const translation = w[ix.translation] || '';
  if (!translation.trim()) continue;
  entries.push({
    word,
    phUKraw: (w[ix.phonetic] || '').trim(),
    translation,
    posRaw: (w[ix.pos] || '').trim(),
    collins: +w[ix.collins] || 0,
    oxford: +w[ix.oxford] || 0,
    frq: +w[ix.frq] || 0,
    bnc: +w[ix.bnc] || 0,
    exchange: (w[ix.exchange] || '').trim(),
    cet4: /\bcet4\b/.test(tag),
    cet6: /\bcet6\b/.test(tag)
  });
}
console.log('cet4/cet6 single-word entries:', entries.length);
const byWord = {}; entries.forEach(e => byWord[e.word] = e);
const cet4 = entries.filter(e => e.cet4);
const cet6only = entries.filter(e => e.cet6 && !e.cet4);
console.log('cet4:', cet4.length, 'cet6only:', cet6only.length);
const collinsDist = {}; cet4.forEach(e => collinsDist[e.collins] = (collinsDist[e.collins] || 0) + 1);
console.log('cet4 collins dist:', JSON.stringify(collinsDist));

// ---- v1 精华合并 ----
const v1 = JSON.parse(fs.readFileSync(base + '/data/words.json', 'utf8'));
const v1map = {}; v1.forEach(w => v1map[w.word] = w);
const migrate = {}; v1.forEach(w => migrate[w.id] = w.word);

const freqOf = e => (e.collins >= 4 || (e.frq > 0 && e.frq <= 3000)) ? 1 : (e.collins >= 2 || (e.frq > 0 && e.frq <= 8000)) ? 2 : 3;
const rank = e => e.frq || e.bnc || 1e9;

// 书① 核心800：v1 全部 + 高星/牛津/高频候选按词频补足
const coreSet = new Set(v1.map(w => w.word).filter(w => byWord[w]));
const cand = cet4.filter(e => (e.collins >= 3 || e.oxford === 1 || (e.frq > 0 && e.frq <= 6000)) && !coreSet.has(e.word)).sort((a, b) => rank(a) - rank(b));
for (const e of cand) { if (coreSet.size >= 800) break; coreSet.add(e.word); }
// 书③ 柯林斯高频
const b3Set = new Set(cet4.filter(e => e.collins >= 4).map(e => e.word));
// 书② 大纲全量 = cet4 ∪ v1
const b2Set = new Set(cet4.map(e => e.word)); v1.forEach(w => b2Set.add(w.word));
// 书④ 六级衔接1200（排除已进大纲书的词，避免跨书重复）
const b4Set = new Set(cet6only.filter(e => !b2Set.has(e.word)).sort((a, b) => rank(a) - rank(b)).slice(0, 1200).map(e => e.word));

const universe = new Set([...b2Set, ...b4Set]);
const out = [];
for (const word of [...universe].sort()) {
  const e = byWord[word], old = v1map[word];
  const b = [];
  if (coreSet.has(word)) b.push(1);
  if (b2Set.has(word)) b.push(2);
  if (b3Set.has(word)) b.push(3);
  if (b4Set.has(word)) b.push(4);
  const phUK = e ? (e.phUKraw ? (e.phUKraw.startsWith('/') ? e.phUKraw : '/' + e.phUKraw + '/') : '') : '';
  out.push({
    word,
    phUK,
    phUS: old ? old.phonetic : '',
    pos: old ? old.pos : (e ? posOf(e) : '—'),
    meaning: old ? old.meaning : (e ? cleanMeaning(e.translation) : ''),
    ex: old ? old.example : '',
    exZh: old ? old.exampleZh : '',
    exAttr: '',
    freq: old ? old.freq : (e ? freqOf(e) : 3),
    collins: e ? e.collins : 0,
    oxford: e ? e.oxford : 0,
    frq: e ? e.frq : 0,
    exchange: e ? e.exchange : '',
    b
  });
}
fs.writeFileSync(base + '/data/words-v2.json', JSON.stringify(out));
fs.writeFileSync(base + '/data/migrate-map.json', JSON.stringify(migrate));
const cnt = n => out.filter(w => w.b.includes(n)).length;
const meta = { universe: out.length, b1: cnt(1), b2: cnt(2), b3: cnt(3), b4: cnt(4), v1InCet4: v1.filter(w => byWord[w.word] && byWord[w.word].cet4).length, coreWithEx: out.filter(w => w.b.includes(1) && w.ex).length };
fs.writeFileSync(base + '/data/books-meta.json', JSON.stringify(meta, null, 2));
console.log('BOOKS:', JSON.stringify(meta));
console.log('core gaps needing curated examples:', out.filter(w => w.b.includes(1) && !w.ex).length);
