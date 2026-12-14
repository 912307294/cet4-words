import fs from 'node:fs';
import path from 'node:path';

const dir = process.cwd() + '/data';
let all = [];
for (let i = 1; i <= 10; i++) {
  const p = path.join(dir, `words_part${String(i).padStart(2, '0')}.json`);
  const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (arr.length !== 50) throw new Error(`${p}: expected 50, got ${arr.length}`);
  all.push(...arr);
}

const seen = new Set();
const req = ['word', 'phonetic', 'pos', 'meaning', 'example', 'exampleZh', 'freq'];
const warns = [];
for (const w of all) {
  for (const k of req) {
    if (w[k] === undefined || w[k] === '') throw new Error(`missing ${k} in ${JSON.stringify(w.word)}`);
  }
  if (seen.has(w.word)) throw new Error(`duplicate word: ${w.word}`);
  seen.add(w.word);
  if (!/^\/.+\/$/.test(w.phonetic)) throw new Error(`bad phonetic: ${w.word} -> ${w.phonetic}`);
  if (![1, 2, 3].includes(w.freq)) throw new Error(`bad freq: ${w.word}`);
  if (!/^[a-z]+$/.test(w.word)) throw new Error(`bad word form: ${w.word}`);
  if (/[a-zA-Z]/.test(w.exampleZh)) warns.push(`exampleZh has latin chars: ${w.word}`);
  const stem = w.word.length > 4 ? w.word.slice(0, -1) : w.word.slice(0, -1);
  if (!w.example.toLowerCase().includes(stem)) warns.push(`example may not contain word: ${w.word} -> ${w.example}`);
}

all.sort((a, b) => a.word.localeCompare(b.word));
all.forEach((w, i) => { w.id = 'w' + String(i + 1).padStart(4, '0'); });

const out = all.map(w => JSON.stringify(w)).join(',\n');
fs.writeFileSync(path.join(dir, 'words.json'), '[\n' + out + '\n]\n', 'utf8');

const freqCount = { 1: 0, 2: 0, 3: 0 };
const letters = {};
for (const w of all) { freqCount[w.freq]++; letters[w.word[0]] = (letters[w.word[0]] || 0) + 1; }
console.log('TOTAL:', all.length);
console.log('FREQ:', JSON.stringify(freqCount));
console.log('LETTERS:', JSON.stringify(letters));
console.log('WARNINGS:', warns.length ? warns.join(' | ') : 'none');
console.log('OK words.json written');
