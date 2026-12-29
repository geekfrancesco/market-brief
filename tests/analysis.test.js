import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSales } from '../src/csv.js';
import { analyze, share } from '../src/analysis.js';
import { recommend } from '../src/ai.js';
import { render, plain } from '../src/report.js';
import { send } from '../src/telegram.js';

const csv = readFileSync('data/sales.csv', 'utf8');
const report = analyze(readSales(csv));
function sample(now = {}, base = 10) {
  const days = [{ orders: base }, { orders: base }, now]
    .map((d, i) => ({ date: '2026-10-0' + (i + 1), orders: 10, stock: 100,
      revenue: i < 2 && !base ? 0 : 1000, ads: 40, ...d }));
  return analyze([{ sku: 'A', days }]);
}

test('CSV — итоги за 5 и 6 октября, взвешенная ДРР', () => {
  assert.deepEqual(report.today, { orders: 120, revenue: 133000, ads: 13834 });
  assert.deepEqual(report.yesterday, { orders: 136, revenue: 141250, ads: 11200 });
  assert.equal(share(report.today).toFixed(1), '10.4');
  assert.equal(report.count, 12);
});

test('CSV — приоритеты, объединение двух сигналов и шестой товар', () => {
  assert.equal(report.urgent, 3);
  assert.deepEqual(report.visible.map(p => p.sku), ['LAMP-01','ORG-04','MUG-02','BOX-05','PIL-06','TOWEL-03']);
  assert.deepEqual(report.visible.at(-2).issues.map(i => i.type), ['ads', 'drop']);
  assert.equal(report.visible[0].cover, 0.3);
});

test('CSV — порядок строк не влияет на результат', () => {
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  assert.deepEqual(analyze(readSales([header, ...rows.reverse()].join('\n'))), report);
});

test('CSV — дубли, пропуски, даты, числа и заголовки', () => {
  const rows = csv.trim().split(/\r?\n/);
  for (const bad of [csv.trim() + '\n' + rows[1], rows.slice(0,-1).join('\n'),
    csv.replace('10-04','09-31'), csv.replace('10-04','10-01'), csv.replace('30000',''),
    csv.replace('30000','-1'), csv.replace('30000','NaN'), csv.replace('sku','id')])
    assert.throws(() => readSales(bad));
});

test('ДРР — границы 15 и 30 процентов', () => {
  assert.equal(sample({ ads: 150 }).visible.length, 0);
  assert.equal(sample({ ads: 151 }).visible.length, 1);
  assert.equal(sample({ ads: 300 }).urgent, 0);
  assert.equal(sample({ ads: 301 }).urgent, 1);
});

test('Реклама без выручки — отдельный сигнал', () => {
  const p = sample({ revenue: 0 }).visible[0];
  assert.equal(p.ratio, null);
  assert.equal(p.issues[0].type, 'noRevenue');
});

test('Падение — отсечение шума, пороги 30 и 50 процентов', () => {
  assert.equal(sample({ orders: 1 }, 2).visible.length, 0);
  assert.equal(sample({ orders: 3 }, 5).visible.length, 0);
  assert.equal(sample({ orders: 7 }).visible[0].drop, 30);
  assert.equal(sample({ orders: 5 }).urgent, 1);
});

test('Запас — границы в два и семь дней, нулевой остаток', () => {
  assert.equal(sample({ stock: 70 }).visible.length, 0);
  assert.equal(sample({ stock: 20 }).visible.length, 1);
  assert.equal(sample({ stock: 20 }).urgent, 0);
  assert.equal(sample({ stock: 19 }).urgent, 1);
  assert.equal(sample({ stock: 0 }).visible[0].issues[0].type, 'empty');
});

test('Нет продаж и отклонений — без деления на ноль', () => {
  const text = render(sample({ orders: 0, ads: 0, revenue: 0 }, 0), new Map());
  assert.match(text, /Отклонений/);
  assert.doesNotMatch(text, /Infinity|NaN|undefined/);
});

test('Все 12 срочных товаров видны с рекомендациями', async () => {
  const products = readSales(csv);
  for (const p of products) p.days[2].stock = 0;
  const r = analyze(products);
  const text = render(r, (await recommend(r.visible)).tips);
  assert.equal(r.urgent, 12);
  for (const p of products) assert.ok(text.includes(p.sku));
  assert.equal(text.match(/→ Уточнить/g).length, 12);
  assert.ok(text.length <= 4096);
});

const mockModel = content => async () => Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
test('Имитация GigaChat — адресный выбор и запрет чужих действий, чисел и свободного текста', async () => {
  const choices = { 'LAMP-01': 'transfer', 'ORG-04': 'transfer', 'MUG-02': 'убыток 42%',
    'BOX-05': 'constructor', 'PIL-06': ['bids'] };
  const result = await recommend(report.visible, 'test', mockModel(JSON.stringify(choices)));
  assert.equal(result.accepted, 1);
  assert.match(result.tips.get('LAMP-01'), /перемещения/);
  const fallback = await recommend(report.visible);
  for (const item of report.visible.slice(1))
    assert.equal(result.tips.get(item.sku), fallback.tips.get(item.sku));
});

test('Имитация GigaChat — таймаут, неизвестный SKU и некорректный JSON', async () => {
  for (const request of [async () => { throw new Error('timeout'); },
    mockModel('{"X":"transfer","LAMP-01":"transfer"}'), mockModel('не JSON')]) {
    const result = await recommend(report.visible, 'test', request);
    assert.equal(result.accepted, 0);
    assert.deepEqual(result.tips, (await recommend(report.visible)).tips);
  }
});

test('CSV → сводка → имитация Telegram с проверкой тела запроса', async () => {
  const text = render(report, (await recommend(report.visible)).tips);
  assert.match(text, /<b>Полотенце<\/b> · TOWEL-03\nЗаказы 20 → 13/);
  assert.match(text, /<b>Срочно · 3<\/b>/);
  assert.match(text, /<b>Проверить · 3<\/b>/);
  assert.equal(text.match(/^→ /gm).length, 6);
  assert.ok(plain(text).includes('ДРР 10,4% (+2,5 п. п.)'));
  let body;
  await send(text, 'test', '123', async (url, opts) => {
    body = JSON.parse(opts.body);
    return Response.json({ ok: true, result: { message_id: 1 } });
  });
  assert.deepEqual(body, { chat_id: '123', text, parse_mode: 'HTML' });
});

test('Имитация Telegram — ошибки не раскрывают токен', async () => {
  for (const request of [async () => Response.json({ ok: false }),
    async url => { throw new Error(url); }]) {
    await assert.rejects(send('отчёт', 'secret', '123', request),
      e => e.message.includes('не подтвердил') && !e.message.includes('secret'));
  }
});

test('HTML — экранирование и восстановление текста без потери символов', async () => {
  const r = structuredClone(report);
  r.visible[0].name = 'A & B <b> &lt;';
  r.visible[0].cover = 0.01;
  const html = render(r, (await recommend(r.visible)).tips);
  assert.ok(html.includes('A &amp; B &lt;b&gt; &amp;lt;'));
  assert.ok(plain(html).includes(r.visible[0].name));
  assert.ok(html.includes('&lt;0,1'));
});

test('При нулевой выручке вчера нет ложного изменения ДРР', async () => {
  const r = structuredClone(report);
  r.yesterday.revenue = 0;
  assert.doesNotMatch(render(r, (await recommend(r.visible)).tips), /п\. п\./);
});

test('Один ограниченный запрос, без повторов при обрыве ответа', async () => {
  const calls = [];
  const result = await recommend(report.visible, 'test', async (url, opts) => {
    calls.push([url, JSON.parse(opts.body)]);
    return Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] });
  });
  assert.equal(result.accepted, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://foundation-models.api.cloud.ru/v1/chat/completions');
  assert.equal(calls[0][1].model, 'GigaChat/GigaChat-4-708B-A41');
  assert.equal(calls[0][1].max_completion_tokens, 4096);
  assert.ok(!('max_tokens' in calls[0][1]));
  assert.ok(Buffer.byteLength(JSON.stringify(calls[0][1].messages)) <= 8000);
});

test('Cloud.ru — исчерпан лимит на рассуждения, сохранены расход и все рекомендации', async () => {
  const usage = { prompt_tokens: 620, completion_tokens: 3840, total_tokens: 4460,
    completion_tokens_details: { reasoning_tokens: 3840 } };
  const result = await recommend(report.visible, 'test', async () => Response.json({
    choices: [{ finish_reason: 'length', message: { content: null } }], usage
  }));
  assert.deepEqual(result.usage, usage);
  assert.equal(result.accepted, 0);
  assert.deepEqual(result.tips, (await recommend(report.visible)).tips);
  assert.equal(result.tips.get('PIL-06'), 'Проверить конверсию рекламного трафика');
});

test('Cloud.ru — при запрете доступа сохраняем рекомендации без смены модели', async () => {
  let calls = 0;
  const result = await recommend(report.visible, 'test', async () => {
    calls++;
    return Response.json({ error: { code: 'MODEL_DENIED' } }, { status: 403 });
  });
  assert.equal(calls, 1);
  assert.match(result.status, /403/);
  assert.equal(result.accepted, 0);
  assert.deepEqual(result.tips, (await recommend(report.visible)).tips);
});

test('Записанный ответ GigaChat для sales.csv — шесть действий, одно отличие от правил', async () => {
  const content = '{"LAMP-01":"delivery","ORG-04":"listing","MUG-02":"bids","BOX-05":"delivery","PIL-06":"bids","TOWEL-03":"price"}';
  const ai = await recommend(report.visible, 'test', mockModel(content));
  const baseline = await recommend(report.visible);
  assert.equal(ai.accepted, 6);
  const differences = [...ai.tips.keys()].filter(sku => ai.tips.get(sku) !== baseline.tips.get(sku));
  assert.deepEqual(differences, ['PIL-06']);
  assert.equal(ai.tips.get('PIL-06'), 'Сверить ДРР кампаний с целевой');
});

test('Два дня — динамика к предыдущему дню, запас по обоим дням', async () => {
  const twoDays = csv.split(/\r?\n/).filter(row => !row.startsWith('2026-10-04')).join('\n');
  const r = analyze(readSales(twoDays));
  assert.equal(r.period, 2);
  assert.equal(r.date, '2026-10-06');
  assert.deepEqual(r.today, report.today);
  assert.deepEqual(r.yesterday, report.yesterday);
  const towel = r.visible.find(p => p.sku === 'TOWEL-03');
  assert.equal(towel.base, 21);
  assert.equal(towel.drop, 800 / 21);
  assert.equal(towel.cover, 230 / 17);
  const text = plain(render(r, (await recommend(r.visible)).tips));
  assert.ok(text.includes('Заказы 21 → 13 −38,1%'));
  assert.ok(text.includes('Заказы по товарам — к предыдущему дню.'));
  assert.ok(text.includes('ДРР 10,4% (+2,5 п. п.)'));
  assert.ok(!text.includes('к среднему'));
});

test('Два дня — переход года, нулевая база и сортировка', () => {
  const [header] = csv.split(/\r?\n/);
  const r = analyze(readSales([header, '2027-01-01,A,Товар,4,400,40,2',
    '2026-12-31,A,Товар,0,0,0,6'].join('\n')));
  assert.equal(r.today.orders, 4);
  assert.equal(r.yesterday.orders, 0);
  assert.equal(r.visible[0].cover, 1);
  assert.equal(r.visible[0].drop, null);
  assert.deepEqual(r.visible[0].issues.map(i => i.type), ['low']);
});

test('Один день, четыре дня, разрыв и разные периоды товаров отклоняются', () => {
  const [header, a, b, c, d, e] = csv.trim().split(/\r?\n/);
  for (const rows of [[a], [a,b,c,c.replace('10-06','10-07')], [a,c], [a,b,d], [b,c,d,e]])
    assert.throws(() => readSales([header, ...rows].join('\n')));
});

test('Три дня — заказы к среднему двух дней, запас по всем трём', async () => {
  const towel = report.visible.find(p => p.sku === 'TOWEL-03');
  assert.equal(towel.base, 20);
  assert.equal(towel.drop, 35);
  assert.equal(towel.cover, 230 / (53 / 3));
  assert.ok(render(report, (await recommend(report.visible)).tips).includes('к среднему за 2 дня'));
});
