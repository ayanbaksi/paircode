import { openStore } from './store/index.js';
import { createApp } from './app.js';
import { DEMO, startDemo } from './demo/index.js';

const PORT = Number(process.env.PORT ?? 3000);
const store = await openStore(process.env);
const demoOn = process.env.DEMO === '1';
const { httpServer, hub, close } = createApp({ store, demo: demoOn ? DEMO : null });

let demo = null;
if (demoOn) demo = await startDemo({ store, hub, speed: Number(process.env.DEMO_SPEED ?? 1) || 1 });

httpServer.listen(PORT, () => console.log(`PairCode listening on http://localhost:${PORT}`));

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  await demo?.stop();
  await close();
  await store.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
