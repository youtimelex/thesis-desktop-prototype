import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { assistantApi } from './server/assistant-api.mjs';
import { attachRecorderRealtime } from './server/recorder-realtime.mjs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const sharedDependencies = realpathSync(join(projectRoot, 'node_modules'));

export default defineConfig(({ command, mode, isPreview }) => {
  const plugins = [react()];
  if (command === 'serve' || isPreview) {
    const env = loadEnv(mode, projectRoot, ['THESIS_ASSISTANT_', 'OPENAI_API_KEY']);
    const live = env.THESIS_ASSISTANT_LIVE === '1';
    const realtimeKey = live ? env.OPENAI_API_KEY : undefined;
    const middleware = assistantApi({
      live,
      apiKey: env.OPENAI_API_KEY,
      recorderRealtime: Boolean(realtimeKey),
    });
    plugins.push({
      name: 'thesis-local-assistant',
      configureServer: server => {
        server.middlewares.use(middleware);
        attachRecorderRealtime(server.httpServer, realtimeKey);
      },
      configurePreviewServer: server => {
        server.middlewares.use(middleware);
        attachRecorderRealtime(server.httpServer, realtimeKey);
      },
    });
  }
  return {
    plugins,
    server: { host: '127.0.0.1', port: 4192, strictPort: true, fs: { allow: [projectRoot, sharedDependencies] } },
    preview: { host: '127.0.0.1', port: 4192, strictPort: true },
  };
});
