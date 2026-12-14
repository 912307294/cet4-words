// p3-enrich: 词卡增强数据管线
// 来源1 ECDICT（MIT）：义项数组 s / 英英释义 d / 考试标签 t / 词形变化 f
// 来源2 DictionaryByGPT4（CC-BY-SA-4.0，GPT-4 生成已抽查审核）：词根 r / 词缀 a / 同族词 fam
import fs from 'node:fs';
const base = process.cwd();

// ---- CSV 解析（同 p1） ----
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
const rows = parseCSV(fs.readFileSync(base + '/data/ecdict.csv', 'utf8'));
const ix = {}; rows[0].forEach((h, i) => ix[h] = i);
const ec = {};
for (let r = 1; r < rows.length; r++) {
  const w = rows[r]; if (w.length < rows[0].length) continue;
  const word = (w[ix.word] || '').trim().toLowerCase();
  if (!word || ec[word]) continue;
  ec[word] = { translation: w[ix.translation] || '', definition: w[ix.definition] || '', tag: w[ix.tag] || '', exchange: w[ix.exchange] || '' };
}
console.log('ecdict rows:', Object.keys(ec).length);

// ---- GPT4 词书 ----
const gpt = {};
for (const l of fs.readFileSync(base + '/data/gptwords.json', 'utf8').split('\n')) {
  if (!l.trim()) continue;
  try { const o = JSON.parse(l); if (o.word && o.content) gpt[o.word.toLowerCase()] = o.content; } catch (e) { }
}

// 分节：兼容 "### 词根分析" / "**4. 词根分析**" / "词根分析：" 等
const HEADS = ['分析词义', '列举例句', '词根分析', '词缀分析', '发展历史和文化背景', '发展历史', '单词变形', '记忆辅助', '小故事'];
function sections(content) {
  const t = content.replace(/\*\*/g, '');
  const re = new RegExp('(?:#{1,6}\\s*)?(?:\\d+\\s*[\\\\.、．]+\\s*)?(' + HEADS.join('|') + ')\\s*[:：]?', 'g');
  const marks = []; let m;
  while ((m = re.exec(t))) marks.push({ name: m[1], start: m.index, end: m.index + m[0].length });
  const out = {};
  for (let i = 0; i < marks.length; i++) {
    const body = t.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : t.length);
    if (!out[marks[i].name]) out[marks[i].name] = body;
  }
  return out;
}
function cleanProse(s, cap) {
  let t = s.replace(/\\n/g, '\n').replace(/^[\s：:]+/, '')
    .replace(/^\s*\d+\s*[\\.、．]\s*/gm, '')
    .replace(/#{1,6}\s*/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .replace(/[\\.\s]+$/, '')
    .trim();
  if (t.length > cap) t = t.slice(0, cap).replace(/[，。；\s]*$/, '') + '…';
  return t;
}

// ---- ECDICT 字段 ----
const POS_SPLIT = /(?<![a-z])(?=(?:n|vt|vi|v|adj|adv|ad|a|prep|conj|pron|art|num|int|abbr|aux)\.)/i;
function sensesOf(tr) {
  const out = []; const seen = new Set();
  for (const line of tr.split(/\\n|\n/)) {
    for (let seg of line.split(POS_SPLIT)) {
      seg = seg.replace(/\[[^\]]*\]/g, '').trim().replace(/^[；;，,\s]+|[；;，,\s]+$/g, '');
      if (!seg) continue;
      const pm = seg.match(/^((?:n|vt|vi|v|adj|adv|ad|a|prep|conj|pron|art|num|int|abbr|aux)\.)\s*/i);
      let p = pm ? pm[1] : '';
      if (/^ad\.$/i.test(p)) p = 'adv.'; else if (/^a\.$/i.test(p)) p = 'adj.';
      const text = pm ? seg.slice(pm[0].length).trim() : seg;
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push([p, text.length > 90 ? text.slice(0, 90) + '…' : text]);
    }
  }
  return out.slice(0, 8);
}
const FORM_KEYS = { p: '过去式', d: '过去分词', i: '现在分词', '3': '三单', s: '复数', r: '比较级', t: '最高级' };
function formsOf(exch, self) {
  const f = {};
  for (const part of exch.split('/')) {
    const [k, v] = part.split(':');
    if (!FORM_KEYS[k] || !v) continue;
    const val = v.split(',')[0].trim().toLowerCase();
    if (val && val !== self && !f[k]) f[k] = val;
  }
  return f;
}
const TAG_KEEP = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was', 'has', 'have', 'not', 'but', 'its', 'can', 'may', 'will', 'word', 'english', 'latin', 'french', 'greek', 'other', 'others']);

// ---- 合并 ----
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'));
const wordSet = new Set(words.map(w => w.word));
const enrich = {};
let nRoot = 0, nFam = 0, nDef = 0;
for (const w of words) {
  const e = ec[w.word] || { translation: '', definition: '', tag: '', exchange: w.exchange || '' };
  const e2 = {};
  const s = sensesOf(e.translation);
  if (s.length) e2.s = s;
  const defs = e.definition.split(/\\n|\n/).map(x => x.trim()).filter(Boolean).slice(0, 2).map(x => x.length > 160 ? x.slice(0, 160) + '…' : x);
  if (defs.length) { e2.d = defs; nDef++; }
  const tags = e.tag.split(/\s+/).filter(t => TAG_KEEP.includes(t));
  if (tags.length) e2.t = tags;
  const f = formsOf(e.exchange || w.exchange || '', w.word);
  if (Object.keys(f).length) e2.f = f;

  const g = gpt[w.word];
  if (g) {
    const sec = sections(g);
    const root = sec['词根分析'] ? cleanProse(sec['词根分析'], 260) : '';
    const affix = sec['词缀分析'] ? cleanProse(sec['词缀分析'], 220) : '';
    if (root && !/没有|无明显|无词根|不存在|not have|no root/i.test(root.slice(0, 30))) { e2.r = root; nRoot++; }
    if (affix && !/^无|没有词缀|无词缀/.test(affix.slice(0, 12))) e2.a = affix;
    // 同族词：引号内或带中文括注的英文词，且在本词库中
    const pool = (root + '\n' + affix);
    const fam = new Set();
    const push = x => {
      const t = x.trim().toLowerCase();
      if (t.length >= 3 && wordSet.has(t) && t !== w.word && !STOP.has(t) && !Object.values(f).includes(t)) fam.add(t);
    };
    for (const m of pool.matchAll(/[“"]([A-Za-z][A-Za-z\-]{2,20})[”"]/g)) push(m[1]);
    for (const m of pool.matchAll(/([A-Za-z]{3,20})\s*[（(][^（）()]*[\u4e00-\u9fa5][^（）()]*[）)]/g)) push(m[1]);
    if (fam.size) { e2.fam = [...fam].slice(0, 8); nFam++; }
  }
  if (Object.keys(e2).length) enrich[w.word] = e2;
}
fs.writeFileSync(base + '/data/enrich-map.json', JSON.stringify(enrich));
const size = fs.statSync(base + '/data/enrich-map.json').size / 1024 / 1024;
console.log('enriched:', Object.keys(enrich).length, '/', words.length, '| root:', nRoot, 'fam:', nFam, 'defEn:', nDef, '| size:', size.toFixed(2) + 'MB');
// 抽样输出
for (const w of ['abandon', 'predict', 'individual', 'attract', 'ability']) {
  console.log('\n===', w, '===');
  console.log(JSON.stringify(enrich[w], null, 1).slice(0, 900));
}