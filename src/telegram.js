import { plain } from './report.js';

export async function send(text, token, chat, request = fetch) {
  if (!token || !chat) throw new Error('Для отправки заполните TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в .env.');
  if (plain(text).length > 4096) throw new Error('Сводка превышает лимит Telegram в 4 096 символов.');
  try {
    const response = await request('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST', signal: AbortSignal.timeout(10000), redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML' })
    });
    const data = await response.json();
    if (!response.ok || !data.ok || !data.result?.message_id) throw new Error();
    return data.result;
  } catch {
    // Ошибка fetch может содержать URL с токеном.
    throw new Error('Telegram не подтвердил отправку. Проверьте сеть, токен и доступ к чату.');
  }
}
