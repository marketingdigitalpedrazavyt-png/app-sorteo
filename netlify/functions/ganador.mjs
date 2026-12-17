// Entrega el ganador SOLO cuando la hora del servidor pasó el 24/12/2026 10:00 (Argentina, UTC-3).
// El ganador lo carga el panel de administración (publicar-ganador) y se guarda en Netlify Blobs.
import { getStore } from '@netlify/blobs';

const UNLOCK = Date.parse('2026-12-24T10:00:00-03:00');
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const out = body => new Response(JSON.stringify(body), { status: 200, headers });

export default async () => {
  const now = Date.now();
  const locked = { locked: true, now, unlockAt: UNLOCK };
  if (now < UNLOCK) return out(locked);
  try {
    const data = await getStore('sorteo').get('ganador', { type: 'json' });
    if (!data || !data.publicado) return out(locked);
    return out({ ...data, locked: false, now, unlockAt: UNLOCK });
  } catch {
    return out(locked);
  }
};
