import { share } from './analysis.js';

const number = n => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const rub = n => number(n) + ' ₽';
const percent = n => n === null ? '—' : number(n) + '%';
function escape(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const bold = text => '<b>' + escape(text) + '</b>';
export function plain(html) {
  return html.replace(/<\/?b>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

function signed(delta) {
  return (delta > 0 ? '+' : '') + number(delta);
}

function change(now, before) {
  return before ? ' (' + signed((now - before) * 100 / before) + '%)' : '';
}

function detail(p, type) {
  switch (type) {
    case 'empty': return 'Остаток ' + bold('0 шт.');
    case 'low': return 'Остаток ' + p.now.stock + ' шт. · ' +
      bold((p.cover < 0.1 ? '<0,1' : '≈ ' + number(p.cover)) + ' дн.');
    case 'noRevenue': return 'Реклама ' + bold(rub(p.now.ads)) + ', выручка ' + bold('0 ₽');
    case 'ads': return 'ДРР ' + bold(percent(p.ratio)) + ' (' + rub(p.now.ads) + ')';
    case 'drop': return 'Заказы ' + number(p.base) + ' → ' + p.now.orders + ' ' + bold('−' + percent(p.drop));
  }
}

export function render(report, tips) {
  const { date, count, today: t, yesterday: y, visible, urgent } = report;
  const delta = share(t) === null || share(y) === null ? ''
    : ' (' + signed(share(t) - share(y)) + ' п. п.)';
  const lines = [
    '☀️ ' + bold('Утренняя сводка') + ' · ' + date.split('-').reverse().join('.'),
    count + ' товаров · к предыдущему дню', '',
    'Выручка ' + bold(rub(t.revenue)) + change(t.revenue, y.revenue),
    'Заказы ' + bold(t.orders) + change(t.orders, y.orders),
    'Реклама ' + bold(rub(t.ads)),
    'ДРР ' + bold(percent(share(t))) + delta
  ];
  if (!visible.length) lines.push('', 'Отклонений по заданным правилам нет.');
  visible.forEach((p, i) => {
    if (i === 0 && urgent) lines.push('', '🔴 ' + bold('Срочно · ' + urgent));
    if (i === urgent) lines.push('', '🟠 ' + bold('Проверить · ' + (visible.length - urgent)));
    lines.push('', bold(p.name) + ' · ' + escape(p.sku), p.issues.map(x => detail(p, x.type)).join(' · '),
      '→ ' + escape(tips.get(p.sku)));
  });
  if (visible.some(p => p.issues.some(x => x.type === 'drop')))
    lines.push('', report.period === 2 ? 'Заказы по товарам — к предыдущему дню.'
      : 'Заказы по товарам — к среднему за 2 дня до отчёта.');
  return lines.join('\n');
}
