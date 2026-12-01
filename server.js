// Top Savaşı – TikTok Live köprüsü
// Kullanım:  node server.js bilgecaptain      (örn. node server.js bilgecaptain)
// Sonra tarayıcıda http://localhost:3000 aç.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const USER = (process.argv[2] || process.env.TIKTOK_USER || 'bilgecaptain').replace(/^@/, '');
const API_KEY = process.env.EULER_API_KEY || undefined; // isteğe bağlı: eulerstream.com

const server = http.createServer((req, res) => {
  const file = path.join(dir, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(file).pipe(res);
});
const wss = new WebSocketServer({ server });

let live = false;
const send = (msg) => {
  const s = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
};
wss.on('connection', (c) => c.send(JSON.stringify({ type: 'status', live })));

function bridge() {
  const conn = new TikTokLiveConnection(USER, API_KEY ? { signApiKey: API_KEY } : {});
  let retry;
  const again = (why) => {
    live = false; send({ type: 'status', live });
    console.log(`Bağlantı yok (${why}). 20 sn sonra tekrar denenecek…`);
    clearTimeout(retry);
    retry = setTimeout(connect, 20000);
  };
  const connect = () =>
    conn.connect()
      .then((s) => { live = true; send({ type: 'status', live }); console.log('TikTok yayınına bağlandı. Oda:', s.roomId); })
      .catch((e) => again(e?.message || 'hata'));

  conn.on(WebcastEvent.CHAT, (d) => {
    if (!d.user?.uniqueId || !d.comment) return;
    send({ type: 'chat', user: d.user.uniqueId, comment: d.comment });
  });
  conn.on(WebcastEvent.GIFT, (d) => {
    // Seri halindeki hediyelerde sadece seri bitince say
    if (d.giftDetails?.giftType === 1 && !d.repeatEnd) return;
    const diamonds = (d.giftDetails?.diamondCount || 1) * Math.max(1, d.repeatCount || 1);
    send({ type: 'gift', user: d.user?.uniqueId || 'biri', name: d.giftDetails?.giftName || 'Hediye', diamonds });
  });
  conn.on(WebcastEvent.LIKE, (d) => {
    send({ type: 'like', user: d.user?.uniqueId || 'biri', count: d.likeCount || 1 });
  });
  conn.on(ControlEvent.DISCONNECTED, () => again('koptu'));
  conn.on(ControlEvent.ERROR, (e) => console.log('Hata:', e?.info || e));
  connect();
}

server.listen(PORT, () => {
  console.log(`Oyun hazır: http://localhost:${PORT}`);
  if (USER) { console.log(`TikTok kullanıcısı: @${USER}`); bridge(); }
  else console.log('Kullanıcı adı verilmedi, demo (bot) modunda çalışıyor. Canlı için: node server.js bilgecaptain');
});
