import { createAdaptorServer } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Engine } from '../core/engine';
import type { Effect } from '../core/types';
import { Room } from '../hub/room';
import { CSP, OVERLAY_CSP, hostKind, keyMatches, originAllowed, publicPath, sensorKey } from '../hub/security';
import type { MicReport } from '../hub/obs';
import type { Secrets } from './store';

export interface AppOptions {
  engine: Engine;
  secrets: Secrets;
  port: number;
  staticDir: string;
  mic?: () => MicReport | null;
  /** Vain demotilassa: paneelin testinapit */
  onTest?: (name: string, now: number) => void;
  say?: (text: string) => Promise<string>;
}

const MAX_SOCKETS = 50;

export function createApp(o: AppOptions) {
  const app = new Hono();
  const publicHost = o.engine.config.publicHost;
  const room = new Room({
    engine: () => o.engine, mic: o.mic, onTest: o.onTest, say: () => o.say ?? null, kick: o.onTest ? () => ({ viewers: 1284, live: true, subs: 68, lastAt: Date.now(), ok: true }) : undefined,
    role: (key) => (['sensor', 'control', 'overlay'] as const).find((r) => keyMatches(key, o.secrets[`${r}Key`])) ?? null,
  });
  app.use('*', async (c, next) => {
    const kind = hostKind(c.req.header('host'), o.port, publicHost);
    if (!kind) return c.text('Kielletty', 403);
    if (kind === 'public' && !publicPath(c.req.path)) return c.text('Ei löydy', 404);
    await next();
    c.header('Content-Security-Policy', ['/', '/index.html'].includes(c.req.path) ? OVERLAY_CSP : CSP);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Cache-Control', 'no-store');
  });
  for (const [path, read] of [['/api/health', 'health'], ['/api/location', 'phone']] as const) {
    app.post(path, async (c, next) => {
      // Avain tarkistetaan ennen kuin sisältöä luetaan.
      return keyMatches(sensorKey(c.req.header('authorization')), o.secrets.sensorKey) ? next() : c.text('Avain ei kelpaa', 401);
    }, bodyLimit({ maxSize: 5_000_000 }), async (c) => {
      const body: unknown = await c.req.json().catch(() => null);
      if (body === null) return c.text('Sisältö ei ole JSONia', 400);
      room[read](body, Date.now());
      if (room.stopped) c.header('X-StriimiLeiska', 'stop');
      return c.json([]); // OwnTracks odottaa JSON-listaa
    });
  }
  app.get('/*', serveStatic({ root: o.staticDir }));

  const server = createAdaptorServer({ fetch: app.fetch }) as Server;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  server.on('upgrade', (req, socket, head) => {
    const kind = hostKind(req.headers.host, o.port, publicHost);
    const ok = req.url === '/ws' && wss.clients.size < MAX_SOCKETS && kind && originAllowed(req.headers.origin, req.headers.host, kind);
    if (!ok) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => accept(ws, kind));
  });

  function accept(ws: WebSocket, kind: 'local' | 'public') {
    // Tunnelista kelpaa vain anturin avain.
    const c = room.join(ws, (role) => kind === 'local' || role === 'sensor');
    ws.on('error', () => ws.terminate());
    ws.on('close', c.closed);
    ws.on('message', (data) => c.message(String(data)));
  }

  return {
    server,
    broadcast: (now: number) => room.broadcast(now),
    effect: (e: Effect) => room.effect(e),
    close() { for (const ws of wss.clients) ws.terminate(); server.close(); },
  };
}
