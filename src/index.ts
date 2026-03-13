import { createBot } from './bot.js';
import { createServer } from './server.js';
import { config } from './config.js';

async function main() {
  const bot = config.botEnabled ? createBot() : null;
  const server = createServer(bot);

  server.listen(config.port, () => {
    console.log(`API listening on http://localhost:${config.port}`);
  });

  if (bot) {
    await bot.launch();
    console.log('Bot started');
  } else {
    console.log('Bot disabled (BOT_ENABLED=0)');
  }

  process.once('SIGINT', () => bot?.stop('SIGINT'));
  process.once('SIGTERM', () => bot?.stop('SIGTERM'));
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
