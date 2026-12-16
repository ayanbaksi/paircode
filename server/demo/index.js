import { DEMO, ensureLiveRoom, seedFinished } from './seed.js';
import { startDemoBot } from './bot.js';

/** Seed both demo rooms and start the bot. Returns the demo info and a stop function. */
export async function startDemo({ store, hub, speed = 1, log = console }) {
  const seeded = await seedFinished(store);
  await ensureLiveRoom(store);
  const bot = startDemoBot({ hub, roomId: DEMO.liveId, speed, log });
  log.info?.(`Demo: live room /r/${DEMO.liveId}, finished report /r/${DEMO.finishedId}/report (key "${DEMO.key}")${seeded ? ', seeded' : ''}`);
  return { info: DEMO, stop: () => bot.stop() };
}

export { DEMO };
