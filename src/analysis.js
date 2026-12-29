export function share({ revenue, ads }) {
  return revenue ? 100 * ads / revenue : null;
}

function totals(products, i) {
  const sums = { orders: 0, revenue: 0, ads: 0 };
  for (const { days } of products) {
    for (const key of Object.keys(sums)) sums[key] += days.at(i)[key];
  }
  return sums;
}

function inspect({ sku, name, days }) {
  const now = days.at(-1);
  const total = days.reduce((sum, d) => sum + d.orders, 0);
  const base = (total - now.orders) / (days.length - 1);
  const pace = total / days.length;
  const cover = pace ? now.stock / pace : null;
  const drop = base ? 100 * (base - now.orders) / base : null;
  const ratio = share(now);
  const issues = [];
  function add(type, urgent, impact) {
    issues.push({ type, urgent, impact });
  }
  if (!now.stock) add('empty', true, pace);
  else if (cover !== null && cover < 7) add('low', cover < 2, -cover);
  if (!now.revenue && now.ads) add('noRevenue', true, now.ads);
  if (ratio > 15) add('ads', ratio > 30, now.ads);
  if (base >= 5 && base - now.orders >= 3 && drop >= 30)
    add('drop', drop >= 50, base - now.orders);

  issues.sort(compare);
  return { sku, name, now, base, cover, drop, ratio, issues };
}

// У разных типов проблем разные единицы измерения — дни, рубли или заказы.
const order = ['empty', 'low', 'noRevenue', 'ads', 'drop'];
function compare(a, b) {
  return b.urgent - a.urgent || order.indexOf(a.type) - order.indexOf(b.type)
    || b.impact - a.impact;
}

export function analyze(products) {
  const flagged = products.map(inspect).filter(p => p.issues.length)
    .sort((a, b) => compare(a.issues[0], b.issues[0]) || a.sku.localeCompare(b.sku));
  const urgent = flagged.filter(p => p.issues[0].urgent).length;
  return {
    date: products[0].days.at(-1).date, count: products.length, period: products[0].days.length,
    today: totals(products, -1), yesterday: totals(products, -2),
    visible: flagged, urgent
  };
}
