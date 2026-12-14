import fs from 'node:fs';

const base = process.cwd();
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'));
const wmap = {}; words.forEach(w => wmap[w.word] = w);

// 词形变化 → 原形 映射
const formMap = {};
for (const w of words) {
  if (!w.exchange) continue;
  for (const part of w.exchange.split('/')) {
    const v = part.split(':')[1];
    if (v && /^[a-z-]+$/.test(v) && !wmap[v]) formMap[v] = w.word;
  }
}

const best = {}; // word -> {score, en, zh, attr}
const lines = fs.readFileSync(base + '/data/cmn-eng/cmn.txt', 'utf8').split('\n');
let used = 0;
for (const line of lines) {
  const p = line.split('\t');
  if (p.length < 3) continue;
  const en = p[0], zh = p[1], attr = p[2];
  if (!zh || !zh.trim()) continue;
  const tokens = en.toLowerCase().match(/[a-z]+/g) || [];
  if (tokens.length < 5 || tokens.length > 14) continue;
  const seen = new Set();
  for (const tk of tokens) {
    const baseW = wmap[tk] ? tk : formMap[tk];
    if (!baseW || seen.has(baseW)) continue;
    seen.add(baseW);
    const w = wmap[baseW];
    if (w.ex) continue; // 已有人工例句优先
    const score = (tk === baseW ? 0 : 1000) + tokens.length;
    if (!best[baseW] || score < best[baseW].score) {
      best[baseW] = { score, en, zh, attr: attr.replace('CC-BY 2.0 (France) Attribution: tatoeba.org ', '') };
    }
  }
  used++;
}
let filled = 0;
for (const word in best) {
  const w = wmap[word];
  w.ex = best[word].en; w.exZh = best[word].zh; w.exAttr = best[word].attr;
  filled++;
}
fs.writeFileSync(base + '/data/words-v2.json', JSON.stringify(words));
const cov = n => {
  const list = words.filter(w => w.b.includes(n));
  return list.filter(w => w.ex).length + '/' + list.length;
};
console.log('sentences scanned:', used, 'filled:', filled);
console.log('coverage b1:', cov(1), 'b2:', cov(2), 'b3:', cov(3), 'b4:', cov(4));
const gaps = words.filter(w => w.b.includes(1) && !w.ex).map(w => w.word);
fs.writeFileSync(base + '/data/core-gaps.json', JSON.stringify(gaps));
console.log('core gaps:', gaps.length, gaps.slice(0, 40).join(','));
