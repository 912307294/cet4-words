import https from 'node:https';
import fs from 'node:fs';

function head(url) {
  return new Promise(res => {
    const req = https.request(url, { method: 'HEAD' }, r => {
      res({ url, status: r.statusCode, len: r.headers['content-length'] });
      r.resume();
    });
    req.on('error', e => res({ url, err: e.message.slice(0, 60) }));
    req.setTimeout(12000, () => { req.destroy(); res({ url, err: 'timeout' }); });
    req.end();
  });
}
const mirrors = [
  'https://raw.kkgithub.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://raw.gitmirror.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://ghproxy.net/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://fastly.jsdelivr.net/gh/skywind3000/ECDICT@master/ecdict.csv',
  'https://gitee.com/mirrors/ECDICT/raw/master/ecdict.csv'
];
for (const u of mirrors) console.log('HEAD', JSON.stringify(await head(u)));

// 下载中英句对包
await new Promise((res, rej) => {
  https.get('https://www.manythings.org/anki/cmn-eng.zip', r => {
    const ws = fs.createWriteStream('data/cmn-eng.zip');
    r.pipe(ws);
    ws.on('finish', () => { ws.close(); res(); });
  }).on('error', rej);
});
console.log('cmn-eng.zip saved', fs.statSync('data/cmn-eng.zip').size);
