import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { createApp } from './src/server/createApp';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApp();

  // Mount Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-vite-client-hmr-websocket',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  /console\.debug\("\[vite\] connecting\.\.\."\);?/g,
                  ''
                )
                .replace(
                  /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
                  '/* HMR WebSocket disabled in AI Studio */'
                )
                .replace(
                  /setupForwardConsoleHandler\(transport,\s*forwardConsole\);?/g,
                  '/* Forward console WebSocket disabled */'
                );
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KitPlan full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
