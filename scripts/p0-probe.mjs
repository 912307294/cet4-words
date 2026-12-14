import https from 'node:https';

function head(url) {
  return new Promise(res => {
    const req = https.request(url, { method: 'HEAD' }, r => {
      res({ url, status: r.statusCode, len: r.headers['content-length'], type: r.headers['content-type'] });
      r.resume();
    });
    req.on('error', e => res({ url, err: e.message }));
    req.setTimeout(15000, () => { req.destroy(); res({ url, err: 'timeout' }); });
    req.end();
  });
}
function getBuf(url, depth = 0) {
  return new Promise((res, rej) => {
    https.get(url, r => {
      if (r.statusCode >= 300 && r.headers.location && depth < 4) return res(getBuf(r.headers.location, depth + 1));
      const c = [];
      r.on('data', d => c.push(d));
      r.on('end', () => res({ status: r.statusCode, type: r.headers['content-type'], buf: Buffer.concat(c) }));
    }).on('error', rej);
  });
}

for (const u of [
  'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://www.manythings.org/anki/cmn-eng.zip'
]) console.log('HEAD', JSON.stringify(await head(u)));

for (const w of ['access', 'abandon']) {
  for (const t of [1, 2]) {
    try {
      const r = await getBuf(`https://dict.youdao.com/dictvoice?audio=${w}&type=${t}`);
      console.log('DICTVOICE', w, 'type=' + t, r.status, r.type, r.buf.length, 'bytes', r.buf.slice(0, 3).toString('hex'));
    } catch (e) { console.log('DICTVOICE', w, t, 'ERR', e.message); }
  }
}
