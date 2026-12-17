'use strict';
const $ = id => document.getElementById(id);
const QS = new URLSearchParams(location.search);
const DEMO = QS.has('demo');
// Modo grabación: lo usa el panel para generar el video. La cuenta regresiva dura ?t= segundos y el ganador es el real del sorteo.
const REC = QS.has('grabar');
const UNLOCK = Date.parse('2026-12-24T10:00:00-03:00'); // 24/12 10:00 hs Argentina
const API = '/.netlify/functions/ganador';
const API_PART = '/.netlify/functions/participantes';

/* ---------- Nieve + confeti ---------- */
const cv = $('snow'), cx = cv.getContext('2d');
const resize = () => { cv.width = innerWidth; cv.height = innerHeight; };
resize(); addEventListener('resize', resize);
const mk = () => ({ x: Math.random() * cv.width, y: Math.random() * -cv.height, r: 1 + Math.random() * 3, v: .4 + Math.random() * 1.2, d: Math.random() * 6.28 });
const flakes = Array.from({ length: 120 }, mk);
let bits = [];
(function loop() {
  cx.clearRect(0, 0, cv.width, cv.height);
  cx.fillStyle = 'rgba(255,255,255,.85)';
  for (const f of flakes) {
    f.y += f.v; f.d += .01; f.x += Math.sin(f.d) * .5;
    if (f.y > cv.height) { f.y = -5; f.x = Math.random() * cv.width; }
    cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 7); cx.fill();
  }
  bits = bits.filter(p => p.life > 0);
  for (const p of bits) { p.vy += .25; p.x += p.vx; p.y += p.vy; p.life--; cx.fillStyle = p.c; cx.fillRect(p.x, p.y, p.s, p.s * .6); }
  requestAnimationFrame(loop);
})();
function confetti() {
  const cols = ['#f2c14e', '#ffd96b', '#fff', '#fff3cf', '#c9962b'];
  for (let k = 0; k < 3; k++) setTimeout(() => {
    for (let i = 0; i < 140; i++) bits.push({
      x: cv.width * (.2 + .6 * Math.random()), y: cv.height * .35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 12 - 3,
      s: 4 + Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)], life: 150
    });
  }, k * 500);
}

/* ---------- Hora del servidor (no depende del reloj de la PC) ---------- */
let offset = 0;       // serverNow - clientNow
let unlockAt = UNLOCK;
const nowS = () => Date.now() + offset;

async function sync() {
  if (DEMO || REC) { unlockAt = Date.now() + (REC ? (+QS.get('t') || 8) : 8) * 1000; return; }
  try {
    const r = await fetch(API, { cache: 'no-store' });
    const j = await r.json();
    offset = j.now - Date.now();
    unlockAt = j.unlockAt;
  } catch { /* sin conexión: se usa el reloj local */ }
}

/* ---------- Cuenta regresiva ---------- */
const pad = n => String(n).padStart(2, '0');
let started = false;
function tick() {
  const ms = unlockAt - nowS();
  if (ms <= 0) { if (!started) { started = true; reveal(); } return; }
  const s = Math.floor(ms / 1000);
  $('d').textContent = pad(Math.floor(s / 86400));
  $('h').textContent = pad(Math.floor(s % 86400 / 3600));
  $('m').textContent = pad(Math.floor(s % 3600 / 60));
  $('s').textContent = pad(s % 60);
}

/* ---------- Participantes en vivo ---------- */
let shown = 0, demoN = 120;
function setCount(n) {
  const from = shown; shown = n;
  const t0 = performance.now(), dur = 900;
  (function step(t) {
    const k = Math.min((t - t0) / dur, 1), v = Math.round(from + (n - from) * (1 - Math.pow(1 - k, 3)));
    $('liveN').textContent = v.toLocaleString('es-AR');
    if (k < 1) requestAnimationFrame(step);
  })(t0);
  $('liveTxt').textContent = n === 1 ? 'persona ya está participando' : 'personas ya están participando';
  $('live').hidden = false;
}
const DEBUG = new URLSearchParams(location.search).has('debug');
function dbg(t) {
  if (!DEBUG) return;
  let d = document.getElementById('dbg');
  if (!d) { d = document.createElement('pre'); d.id = 'dbg'; d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;max-width:94vw;background:#000c;color:#9f9;padding:8px;font:12px monospace;white-space:pre-wrap;margin:0'; document.body.append(d); }
  d.textContent = t;
}
async function pollParticipantes() {
  if (started) return;
  try {
    if (DEMO) { demoN += 1 + Math.floor(Math.random() * 4); setCount(demoN); return; }
    const r = await fetch(API_PART, { cache: 'no-store' });
    const txt = await r.text();
    dbg(`participantes → HTTP ${r.status}\n${txt.slice(0, 300)}`);
    const j = JSON.parse(txt);
    if (j.ok && typeof j.participantes === 'number' && j.participantes !== shown) setCount(j.participantes);
  } catch (e) { dbg('participantes → ERROR ' + e.message); /* si falla, el contador simplemente no se muestra */ }
}

/* ---------- Revelado ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchWinner() {
  if (DEMO) return {
    locked: false,
    usuario: 'usuario_demo', foto: '', comentario: '¡Quiero viajar! @amigo1 @amigo2 @amigo3',
    premio: 'Premio del sorteo', semilla: 'demo', total: 128,
    participantes: ['maria_g', 'juan_p', 'lucas88', 'ana.l', 'sofi_m', 'pedro_x', 'usuario_demo']
  };
  const r = await fetch(API, { cache: 'no-store' });
  return r.json();
}

async function reveal() {
  $('countdown').hidden = true;
  $('loader').hidden = false;
  const wheel = $('wheel');

  // Pido el resultado mientras corre la animación (reintenta si el servidor aún no lo libera)
  let data = null;
  const pull = (async () => {
    for (let i = 0; i < 60 && (!data || data.locked); i++) {
      try { data = await fetchWinner(); } catch { }
      if (data && !data.locked) break;
      await sleep(1500);
    }
  })();

  const names = () => (data && data.participantes && data.participantes.length) ? data.participantes : ['🎁', '🎄', '⭐', '🔔', '🎅', '❄️'];
  const t0 = Date.now(), MIN = 6500;
  while (Date.now() - t0 < MIN || !data || data.locked) {
    const n = names();
    const el = Date.now() - t0;
    wheel.textContent = (n[0].length > 2 ? '@' : '') + n[Math.floor(Math.random() * n.length)];
    if (el > MIN + 15000) break; // no se queda colgado
    await sleep(70 + Math.min(el / MIN, 1) * 180);
  }
  await pull;

  if (!data || data.locked || !data.usuario) {
    $('loader').hidden = true; $('pending').hidden = false; return;
  }
  $('loaderText').textContent = '¡Es este!';
  wheel.textContent = '@' + data.usuario;
  await sleep(1400);

  $('wUser').textContent = '@' + data.usuario;
  $('wComment').textContent = data.comentario ? '“' + data.comentario + '”' : '';
  $('wComment').hidden = !data.comentario;
  if (data.foto) $('wPhoto').src = data.foto; else $('wPhoto').style.display = 'none';
  $('wPrize').textContent = data.premio || '';
  const dia = data.fechaSorteo ? new Date(data.fechaSorteo).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }) : '';
  $('proof').textContent = `Sorteo realizado${dia ? ' el ' + dia : ''} entre ${data.total} participantes · Semilla pública: ${data.semilla}`;
  $('loader').hidden = true; $('winner').hidden = false;
  confetti();
}

(async () => { await sync(); tick(); setInterval(tick, 250); pollParticipantes(); setInterval(pollParticipantes, DEMO ? 3000 : 5 * 60 * 1000); })();
