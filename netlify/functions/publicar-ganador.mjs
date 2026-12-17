// Lo llama el panel de administración (en la PC) para cargar o quitar al ganador en el servidor.
// Protegido con la clave ADMIN_KEY (variable de entorno de Netlify).
import { getStore } from '@netlify/blobs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default async (req) => {
  const key = process.env.ADMIN_KEY;
  if (!key || req.headers.get('x-admin-key') !== key) return json({ error: 'No autorizado' }, 401);
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const store = getStore('sorteo');
  const body = await req.json();

  if (body.accion === 'despublicar') {
    const actual = (await store.get('ganador', { type: 'json' })) || {};
    await store.setJSON('ganador', { ...actual, publicado: false });
    return json({ ok: true, publicado: false });
  }
  if (body.accion === 'publicar') {
    const g = body.ganador || {};
    if (!g.usuario) return json({ error: 'Falta el usuario' }, 400);
    if (g.foto && !/^data:image\/(jpeg|png|webp);base64,/.test(g.foto)) return json({ error: 'Foto no válida' }, 400);
    await store.setJSON('ganador', { ...g, publicado: true });
    return json({ ok: true, publicado: true });
  }
  return json({ error: 'Acción desconocida' }, 400);
};
