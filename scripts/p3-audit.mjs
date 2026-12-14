// p3-audit: 审核 GPT4 词书数据 —— 覆盖率 / 分节完整性 / 抽查词根
import fs from 'node:fs';
const base = process.cwd();
const lines = fs.readFileSync(base + '/data/gptwords.json', 'utf8').split('\n').filter(l => l.trim());
const map = {};
let bad = 0;
for (const l of lines) {
  try { const o = JSON.parse(l); if (o.word && o.content) map[o.word.toLowerCase()] = o.content; }
  catch (e) { bad++; }
}
console.log('gpt entries:', Object.keys(map).length, 'bad lines:', bad);

const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'));
const ours = words.map(w => w.word);
const hit = ours.filter(w => map[w]);
console.log('coverage:', hit.length, '/', ours.length, '=', (hit.length / ours.length * 100).toFixed(1) + '%');
for (const b of [1, 2, 3, 4]) {
  const bw = words.filter(w => w.b.includes(b));
  console.log('book', b, ':', bw.filter(w => map[w.word]).length, '/', bw.length);
}

// 分节识别：标题可能是 "### 词根分析" 或 "词根分析：" 等
function section(content, name) {
  const re = new RegExp('(?:#{1,4}\\s*|\\*\\*)?' + name + '(?:\\*\\*)?[:：]?\\s*\\n?([\\s\\S]*?)(?=\\n\\s*(?:#{1,4}\\s*|\\*\\*)?(?:分析词义|列举例句|词根分析|词缀分析|发展历史|单词变形|记忆辅助|小故事)|$)');
  const m = content.match(re);
  return m ? m[1].trim() : '';
}
let hasRoot = 0, hasAffix = 0, hasForms = 0, hasMnem = 0;
for (const w of hit) {
  const c = map[w];
  if (section(c, '词根分析')) hasRoot++;
  if (section(c, '词缀分析')) hasAffix++;
  if (section(c, '单词变形')) hasForms++;
  if (section(c, '记忆辅助')) hasMnem++;
}
console.log('sections among hits: root', hasRoot, 'affix', hasAffix, 'forms', hasForms, 'mnemonic', hasMnem);

// 抽查样本：打印词根+词缀段落全文人工审核
const samples = ['abandon', 'ability', 'predict', 'transport', 'individual', 'inspect', 'respect', 'visible', 'biology', 'geography', 'export', 'attract'];
for (const w of samples) {
  const c = map[w];
  if (!c) { console.log('\n=== ' + w + ' MISSING ==='); continue; }
  console.log('\n=== ' + w + ' ===');
  console.log('[词根] ' + section(c, '词根分析').slice(0, 400));
  console.log('[词缀] ' + section(c, '词缀分析').slice(0, 400));
}
fs.writeFileSync(base + '/data/gpt4-audit-samples.json', JSON.stringify(samples.map(w => ({ word: w, root: map[w] ? section(map[w], '词根分析') : null, affix: map[w] ? section(map[w], '词缀分析') : null })), null, 2));