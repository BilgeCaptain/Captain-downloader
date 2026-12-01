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
  const file = path.join(dir, (req.url || '').startsWith('/arena') ? 'arena.html' : 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(file).on('error', () => res.end('Dosya bulunamadı: ' + path.basename(file))).pipe(res);
});
const wss = new WebSocketServer({ server });

let live = false;
const send = (msg) => {
  const s = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
};
wss.on('connection', (c) => c.send(JSON.stringify({ type: 'status', live })));

// tiktok-live-connector'ın yeni sürümü alanları düzleştirmeden verir:
//   sohbet metni → event.content, kullanıcı adı → event.user.displayId, kullanıcı no → event.user.id
// Eski sürüm ise comment / uniqueId kullanır. İkisini de destekliyoruz.
const nameOf = (u, d) =>
  u?.displayId || u?.uniqueId || d?.uniqueId || u?.nickname || d?.nickname || (u?.id ? `id${u.id}` : '') || 'izleyici';
const idOf = (u, d) =>
  String(u?.id || u?.userId || d?.userId || u?.displayId || u?.uniqueId || d?.uniqueId || u?.nickname || Math.random());

const picOf = (u, d) =>
  u?.profilePicture?.url || u?.profilePicture?.urls?.[0] || u?.profilePicture?.m_urls?.[0] || u?.avatarThumb?.urlList?.[0] || u?.profilePictureUrl || d?.profilePictureUrl || '';

function bridge() {
  // processInitialData:false → bağlanınca gelen eski mesajlar tahmin olarak sayılmasın
  const conn = new TikTokLiveConnection(USER, { processInitialData: false, ...(API_KEY ? { signApiKey: API_KEY } : {}) });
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

  let warned = false;
  conn.on(WebcastEvent.CHAT, (d) => {
    const comment = String(d.content ?? d.comment ?? '').trim();
    if (!comment) {
      const fieldMissing = d.content === undefined && d.comment === undefined;
      if (fieldMissing && !warned) { warned = true; console.log('⚠️ Sohbet olayı geldi ama metin alanı yok. Alanlar:', Object.keys(d)); }
      return;
    }
    const user = nameOf(d.user, d);
    console.log(`💬 ${user}: ${comment}`);            // sohbet buraya düşüyorsa TikTok bağlantısı çalışıyor demektir
    if (!live) { live = true; send({ type: 'status', live }); }   // mesaj akıyorsa yayın bağlıdır
    send({ type: 'chat', user, id: idOf(d.user, d), pic: picOf(d.user, d), comment });
  });
  conn.on(WebcastEvent.GIFT, (d) => {
    const g = d.gift || d.giftDetails;                // yeni: gift.*  /  eski: giftDetails.*
    const streakable = (g?.type ?? g?.giftType) === 1;
    const streakEnded = d.repeatEnd === true || Number(d.repeatEnd) === 1;
    if (streakable && !streakEnded) return;           // seri halindeki hediyelerde sadece seri bitince say
    const diamonds = (g?.diamondCount || 1) * Math.max(1, Number(d.repeatCount) || 1);
    const user = nameOf(d.user, d);
    console.log(`🎁 ${user}: ${g?.name || g?.giftName || 'Hediye'} x${d.repeatCount || 1}`);
    send({ type: 'gift', user, pic: picOf(d.user, d), name: g?.name || g?.giftName || 'Hediye', diamonds });
  });
  conn.on(WebcastEvent.LIKE, (d) => {
    send({ type: 'like', user: nameOf(d.user, d), pic: picOf(d.user, d), count: Number(d.count ?? d.likeCount) || 1 });
  });
  conn.on(WebcastEvent.FOLLOW, (d) => {
    const user = nameOf(d.user, d);
    console.log(`➕ ${user} takip etti`);
    send({ type: 'follow', user, pic: picOf(d.user, d) });
  });
  // Yayına giren herkes oyuna katılır
  conn.on(WebcastEvent.MEMBER, (d) => {
    const user = nameOf(d.user, d);
    console.log(`👋 ${user} yayına girdi`);
    send({ type: 'join', user, pic: picOf(d.user, d) });
  });
  // Yayındaki en aktif izleyiciler (TikTok tüm listeyi vermez, ilk sıradakileri verir)
  conn.on(WebcastEvent.ROOM_USER, (d) => {
    for (const v of (d.topViewers || []).slice(0, 20)) {
      const u = v?.user;
      if (u) send({ type: 'join', user: nameOf(u, v), pic: picOf(u, v) });
    }
  });
  conn.on(ControlEvent.DISCONNECTED, () => again('koptu'));
  conn.on(ControlEvent.ERROR, (e) => console.log('Hata:', e?.info || e, e?.exception?.message || ''));
  connect();
}

server.listen(PORT, () => {
  console.log(`Oyun hazır: http://localhost:${PORT}`);
  if (USER) { console.log(`TikTok kullanıcısı: @${USER}`); bridge(); }
  else console.log('Kullanıcı adı verilmedi, demo (bot) modunda çalışıyor. Canlı için: node server.js bilgecaptain');
});
