import { readFileSync } from 'node:fs';

const prompt = readFileSync(new URL('../prompts/recommendations.txt', import.meta.url), 'utf8');
const actions = {
  empty: { supply: 'Уточнить срок пополнения', inventory: 'Сверить остатки по складам' },
  low: { delivery: 'Уточнить дату поставки', transfer: 'Проверить возможность перемещения' },
  noRevenue: { listing: 'Проверить доступность карточки', campaign: 'Проверить настройки кампании' },
  ads: { bids: 'Сверить ДРР кампаний с целевой', conversion: 'Проверить конверсию рекламного трафика' },
  drop: { price: 'Проверить цену и участие в акциях', views: 'Сравнить просмотры карточки по дням' }
};

export async function recommend(items, key, request = fetch) {
  const facts = items.map(({ sku, issues, now, base, cover, ratio }) => ({
    sku, signals: issues.map(i => i.type), orders: now.orders, previousAverage: base,
    stockDays: cover, adSharePercent: ratio, adSpend: now.ads, revenue: now.revenue,
    actions: actions[issues[0].type]
  }));
  const tips = new Map(facts.map(f => [f.sku,
    f.actions.conversion && f.signals.includes('drop') ? f.actions.conversion : Object.values(f.actions)[0]
  ]));
  let accepted = 0;
  let status = 'по правилам';
  let usage;
  if (key && facts.length) {
    const messages = [{ role: 'system', content: prompt },
      { role: 'user', content: JSON.stringify(facts) }];
    if (Buffer.byteLength(JSON.stringify(messages)) > 8000)
      return { tips, accepted, status: 'по правилам. Запрос к GigaChat длиннее 8 000 байт' };
    try {
      const response = await request('https://foundation-models.api.cloud.ru/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(60000), redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: 'GigaChat/GigaChat-4-708B-A41', messages,
          temperature: 0, max_completion_tokens: 4096, response_format: { type: 'json_object' }
        })
      });
      if (response.status === 403)
        return { tips, accepted, status: 'по правилам. Cloud.ru вернул 403. Проверьте доступ ключа к GigaChat' };
      if (!response.ok) throw new Error();
      const data = await response.json();
      usage = data.usage;
      if (data.choices[0].finish_reason === 'length')
        return { tips, accepted, usage, status: 'по правилам. GigaChat исчерпал лимит токенов до конца ответа' };
      if (data.choices[0].finish_reason !== 'stop') throw new Error();
      const choices = JSON.parse(data.choices[0].message.content);
      if (!choices || typeof choices !== 'object' || Array.isArray(choices) ||
          Object.keys(choices).some(key => !tips.has(key))) throw new Error();
      for (const { sku, actions } of facts) {
        const code = choices[sku];
        if (typeof code === 'string' && Object.hasOwn(actions, code)) {
          tips.set(sku, actions[code]);
          accepted++;
        }
      }
      status = 'от GigaChat — ' + accepted + ', по правилам — ' + (facts.length - accepted);
    } catch {
      status = 'по правилам. Не удалось получить корректный ответ от Cloud.ru';
    }
  }
  return { tips, status, accepted, usage };
}
