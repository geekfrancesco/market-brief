import { parse } from 'csv-parse/sync';

const columns = 'date,sku,name,orders,revenue,ad_spend,stock';
const day = 86400000;

export function readSales(text) {
  const [header, ...rows] = parse(text, { bom: true, trim: true, skip_empty_lines: true });
  if (header?.length !== 7 || header.join(',') !== columns || !rows.length)
    throw new Error('Проверьте названия и порядок столбцов в CSV. Под заголовком должна быть хотя бы одна строка данных.');

  const products = new Map();
  for (const [i, [date, sku, name, ...values]] of rows.entries()) {
    const fail = reason => { throw new Error('CSV, строка ' + (i + 2) + ' — ' + reason); };
    const time = Date.parse(date);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(time) ||
        new Date(time).toISOString().slice(0, 10) !== date) fail('проверьте дату и формат ГГГГ-ММ-ДД');
    if (!/^[A-Z0-9_-]{1,20}$/.test(sku) || !name || name.length > 40 || /[\p{C}]/u.test(name))
      fail('проверьте SKU и название');
    if (!values.every(x => /^\d{1,9}$/.test(x))) fail('заказы, выручка, реклама и остаток должны быть целыми числами от 0 до 999 999 999');
    const [orders, revenue, ads, stock] = values.map(Number);
    if (!products.has(sku)) products.set(sku, { sku, name, days: [] });
    const product = products.get(sku);
    if (product.name !== name) fail('у артикула ' + sku + ' разные названия');
    if (product.days.some(d => d.date === date)) fail('повторная запись для ' + sku + ' за ' + date);
    product.days.push({ date, time, orders, revenue, ads, stock });
  }
  const dates = [...new Set(rows.map(row => row[0]))].sort();
  if (![2, 3].includes(dates.length) ||
      dates.some((date, i) => Date.parse(date) !== Date.parse(dates[0]) + i * day))
    throw new Error('В CSV должны быть данные за два или три дня подряд.');
  for (const { sku, days } of products.values()) {
    days.sort((a, b) => a.time - b.time);
    if (days.length !== dates.length)
      throw new Error(sku + ' — не хватает данных за один или несколько дней');
  }
  return [...products.values()];
}
