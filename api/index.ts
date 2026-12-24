import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from '../src/server/createApp';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url || '/';
    if (rawUrl.startsWith('/api/index')) {
      const parsed = new URL(rawUrl, 'http://localhost');
      const subPath = parsed.searchParams.get('__vercel_path') || '';
      parsed.searchParams.delete('__vercel_path');
      const remainingSearch = parsed.searchParams.toString();
      const normalizedPath = subPath
        ? `/api/${subPath.replace(/^\/+/, '')}`
        : '/api';
      req.url = remainingSearch
        ? `${normalizedPath}?${remainingSearch}`
        : normalizedPath;
    }

    return (
      app as unknown as (req: IncomingMessage, res: ServerResponse) => void
    )(req, res);
  } catch (err) {
    console.error('Vercel API handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: 'Internal server error.' }));
    }
  }
}
