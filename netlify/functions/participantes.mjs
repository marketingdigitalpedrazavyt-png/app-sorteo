// Devuelve SOLO la cantidad de participantes válidos (sin nombres). Lee el número que guarda la tarea programada.
import { getStore } from '@netlify/blobs';

const headers = { 'Content-Type': 'application/json' };
export default async () => {
  try {
    const st = await getStore('sorteo').get('contador', { type: 'json' });
    if (!st) return new Response(JSON.stringify({ ok: false }), { headers: { ...headers, 'Cache-Control': 'no-store' } });
    return new Response(JSON.stringify({ ok: true, participantes: st.participantes, actualizado: st.actualizado }),
      { headers: { ...headers, 'Cache-Control': 'public, max-age=30, s-maxage=60' } });
  } catch {
    return new Response(JSON.stringify({ ok: false }), { headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
};
