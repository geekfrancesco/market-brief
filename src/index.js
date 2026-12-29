import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { readSales } from './csv.js';
import { analyze } from './analysis.js';
import { recommend } from './ai.js';
import { render, plain } from './report.js';
import { send } from './telegram.js';

async function main() {
  const demo = process.argv.includes('--demo');
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, CLOUDRU_API_KEY } = process.env;
  const useAI = !demo && process.argv.includes('--ai');
  const key = useAI ? CLOUDRU_API_KEY?.trim() : undefined;
  if (useAI && !key) console.warn('Для режима --ai укажите CLOUDRU_API_KEY в .env.');
  const report = analyze(readSales(readFileSync('data/sales.csv', 'utf8')));
  const { tips, status, usage } = await recommend(report.visible, key);
  const html = render(report, tips);
  const text = plain(html);
  mkdirSync('output', { recursive: true });
  writeFileSync('output/latest.txt', text, 'utf8');
  console.log(text);
  console.log('\nРекомендации ' + status + '. Сводка в output/latest.txt');
  if (usage) console.log('Токены (вход / выход)', usage.prompt_tokens, '/', usage.completion_tokens);
  if (demo) return;
  await send(html, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID);
  console.log('Telegram подтвердил отправку.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
