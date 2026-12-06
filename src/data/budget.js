/**
 * Zálohy vs. skutečné náklady za zúčtovací období a měsíční přehled.
 *
 * Spotřebu mezi dvěma odečty rozpočítáváme rovnoměrně do dnů (stejně jako zbytek appky).
 * Všechna data jsou lokální kalendářní dny (YYYY-MM-DD), počítáme v celých dnech.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000

export function parseDay(iso) {
  if (!iso || typeof iso !== 'string' || !ISO_DATE_RE.test(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return Number.isNaN(date.getTime()) ? null : date
}

export function toISODay(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Počet dní mezi dvěma lokálními daty (zaokrouhleno kvůli letnímu času). */
export function diffDays(a, b) {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS)
}

export function addDays(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n)
}

function addYears(date, n) {
  const target = new Date(date.getFullYear() + n, date.getMonth(), date.getDate())
  // 29. 2. → 28. 2. v nepřestupném roce
  if (target.getMonth() !== date.getMonth()) return new Date(date.getFullYear() + n, date.getMonth() + 1, 0)
  return target
}

/**
 * Intervaly mezi body měření: [{ start: Date, end: Date, days, consumption, perDay }]
 * Bez výchozího stavu nejde spotřebu spočítat z rozdílu, proto vrací [] (zálohy pak nejsou k dispozici).
 */
export function buildIntervals(entries, initialValue, initialDate) {
  const init = parseDay(initialDate)
  if (initialValue == null || Number.isNaN(Number(initialValue)) || !init) return []
  const points = [
    { date: init, value: Number(initialValue) },
    ...[...entries]
      .map((e) => ({ date: parseDay(e.date), value: Number(e.value) }))
      .filter((p) => p.date && !Number.isNaN(p.value))
      .sort((a, b) => a.date - b.date),
  ]
  const out = []
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const cur = points[i]
    const days = diffDays(prev.date, cur.date)
    if (days <= 0) continue
    const consumption = Math.max(0, cur.value - prev.value)
    out.push({ start: prev.date, end: cur.date, days, consumption, perDay: consumption / days })
  }
  return out
}

/** Spotřeba v rozsahu [from, to) podle překryvu s intervaly. */
export function consumptionBetween(intervals, from, to) {
  let total = 0
  for (const iv of intervals) {
    const s = iv.start > from ? iv.start : from
    const e = iv.end < to ? iv.end : to
    const d = diffDays(s, e)
    if (d > 0) total += iv.perDay * d
  }
  return total
}

/** Kolik dní z rozsahu [from, to) je pokryto měřením. */
export function measuredDaysBetween(intervals, from, to) {
  let total = 0
  for (const iv of intervals) {
    const s = iv.start > from ? iv.start : from
    const e = iv.end < to ? iv.end : to
    const d = diffDays(s, e)
    if (d > 0) total += d
  }
  return total
}

/** Denní spotřeba v konkrétní den, nebo null, když ten den nebyl změřen. */
function rateOnDay(intervals, day) {
  for (const iv of intervals) {
    if (day >= iv.start && day < iv.end) return iv.perDay
  }
  return null
}

/** Průměrná denní spotřeba za posledních `days` dní měření (končí posledním odečtem). */
export function recentRate(intervals, days) {
  if (intervals.length === 0) return 0
  const end = intervals[intervals.length - 1].end
  const firstStart = intervals[0].start
  let start = addDays(end, -days)
  if (start < firstStart) start = firstStart
  const span = diffDays(start, end)
  return span > 0 ? consumptionBetween(intervals, start, end) / span : 0
}

/**
 * Odhad spotřeby v rozsahu [from, to), kde ještě nejsou odečty.
 * Den po dni: když máme změřený stejný den o rok dřív, použijeme ho (sezónnost).
 * Jinak použijeme průměr posledních 30 dní.
 */
export function forecastBetween(intervals, from, to, fallbackPerDay) {
  let total = 0
  let fromLastYear = 0
  const n = diffDays(from, to)
  for (let i = 0; i < n; i++) {
    const day = addDays(from, i)
    const ly = rateOnDay(intervals, addYears(day, -1))
    if (ly != null) {
      total += ly
      fromLastYear++
    } else {
      total += fallbackPerDay
    }
  }
  return { total, days: n, fromLastYear }
}

/**
 * Zúčtovací období obsahující `asOf`: začíná v den a měsíc z `billingStart`, trvá 1 rok.
 * Vrací { start, end } (end je první den dalšího období, tj. exkluzivní).
 */
export function billingPeriodFor(billingStart, asOf) {
  let start = parseDay(billingStart)
  if (!start || !asOf) return null
  while (addYears(start, 1) <= asOf) start = addYears(start, 1)
  while (start > asOf) start = addYears(start, -1)
  return { start, end: addYears(start, 1) }
}

/**
 * Hlavní výpočet záloh.
 * resources: [{ key, intervals, price, covered }]
 * Vrací null, když chybí data nebo nastavení.
 */
export function computeBudget({ resources, advanceMonthly, billingStart }) {
  const covered = resources.filter((r) => r.covered && r.intervals.length > 0)
  if (!(advanceMonthly > 0) || covered.length === 0) return null

  // Stav počítáme k nejstaršímu z posledních odečtů, ať jsou elektřina i voda srovnatelné.
  const asOf = covered.map((r) => r.intervals[r.intervals.length - 1].end).reduce((a, b) => (a < b ? a : b))
  const period = billingPeriodFor(billingStart, asOf)
  if (!period) return null

  const periodDays = diffDays(period.start, period.end)
  const elapsedDays = diffDays(period.start, asOf)
  const remainingDays = periodDays - elapsedDays
  const yearlyAdvance = advanceMonthly * 12
  const advancePerDay = yearlyAdvance / periodDays
  const advancesToDate = advancePerDay * elapsedDays

  const perResource = covered.map((r) => {
    const fromStart = r.intervals[0].start > period.start ? r.intervals[0].start : period.start
    const used = consumptionBetween(r.intervals, period.start, asOf)
    const unmeasuredDays = diffDays(period.start, fromStart) // začátek období bez dat
    const last30 = recentRate(r.intervals, 30)
    const ahead = forecastBetween(r.intervals, asOf, period.end, last30)
    // Den(y) před prvním měřením v období dopočítáme celkovým průměrem
    const lifetimePerDay = recentRate(r.intervals, 100000)
    const gapEstimate = unmeasuredDays > 0 ? lifetimePerDay * unmeasuredDays : 0
    return {
      key: r.key,
      price: r.price,
      costToDate: (used + gapEstimate) * r.price,
      forecastCost: ahead.total * r.price,
      last30CostPerDay: last30 * r.price,
      fromLastYearDays: ahead.fromLastYear,
    }
  })

  const costToDate = perResource.reduce((s, r) => s + r.costToDate, 0)
  const forecastRest = perResource.reduce((s, r) => s + r.forecastCost, 0)
  const currentCostPerDay = perResource.reduce((s, r) => s + r.last30CostPerDay, 0)
  const projectedTotal = costToDate + forecastRest
  const balanceToDate = advancesToDate - costToDate // + = máte rezervu
  const projectedBalance = yearlyAdvance - projectedTotal // + = přeplatek
  const allowedPerDay = remainingDays > 0 ? (yearlyAdvance - costToDate) / remainingDays : null
  const usesLastYear = perResource.some((r) => r.fromLastYearDays > 0)

  return {
    period,
    asOf,
    periodDays,
    elapsedDays,
    remainingDays,
    advanceMonthly,
    yearlyAdvance,
    advancesToDate,
    costToDate,
    forecastRest,
    projectedTotal,
    balanceToDate,
    projectedBalance,
    currentCostPerDay,
    allowedPerDay,
    usesLastYear,
    perResource,
  }
}

/**
 * Měsíční náklady (kalendářní měsíce) pro graf.
 * Vrací [{ key: 'YYYY-MM', year, month, cost: {elec, water}, measuredDays, daysInMonth, isPartial, scale }]
 * Neúplné měsíce přepočítáme na celý měsíc (scale = dní v měsíci / změřené dny).
 */
export function monthlyCosts(resources) {
  const active = resources.filter((r) => r.intervals.length > 0)
  if (active.length === 0) return []
  const first = active.map((r) => r.intervals[0].start).reduce((a, b) => (a < b ? a : b))
  const last = active.map((r) => r.intervals[r.intervals.length - 1].end).reduce((a, b) => (a > b ? a : b))

  const months = []
  let cursor = new Date(first.getFullYear(), first.getMonth(), 1)
  while (cursor < last) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)
    const daysInMonth = diffDays(cursor, next)
    const row = {
      key: toISODay(cursor).slice(0, 7),
      year: cursor.getFullYear(),
      month: cursor.getMonth() + 1,
      daysInMonth,
      cost: {},
      measured: {},
      measuredDays: daysInMonth,
    }
    for (const r of active) {
      const measured = measuredDaysBetween(r.intervals, cursor, next)
      row.cost[r.key] = consumptionBetween(r.intervals, cursor, next) * r.price
      row.measured[r.key] = measured
      row.measuredDays = Math.min(row.measuredDays, measured)
    }
    row.isPartial = row.measuredDays < daysInMonth
    months.push(row)
    cursor = next
  }
  return months
}

/**
 * Kumulativní průběh za zúčtovací období pro graf: zálohy, skutečné náklady a odhad.
 * Body po týdnech od začátku období + den posledního odečtu + konec období.
 */
export function cumulativeSeries(budget, resources) {
  if (!budget) return []
  const covered = resources.filter((r) => r.covered && r.intervals.length > 0)
  const { period, asOf } = budget
  const advancePerDay = budget.yearlyAdvance / budget.periodDays
  const costAt = (day) =>
    covered.reduce((s, r) => s + consumptionBetween(r.intervals, period.start, day) * r.price, 0)
  // Začátek období bez měření (jen když billingStart < výchozí datum) dopočítáme v costToDate; pro graf posuneme křivku o tento rozdíl.
  const gapCost = budget.costToDate - costAt(asOf)

  const days = []
  for (let d = period.start; d < period.end; d = addDays(d, 7)) days.push(d)
  days.push(asOf, period.end)
  const unique = [...new Map(days.map((d) => [d.getTime(), d])).values()].sort((a, b) => a - b)

  return unique.map((day) => {
    const elapsed = diffDays(period.start, day)
    const point = { t: day.getTime(), date: toISODay(day), advance: advancePerDay * elapsed }
    if (day <= asOf) point.actual = costAt(day) + (elapsed > 0 ? gapCost * Math.min(1, elapsed / Math.max(1, budget.elapsedDays)) : 0)
    if (day >= asOf) {
      let ahead = 0
      for (const r of covered) {
        const fallback = recentRate(r.intervals, 30)
        ahead += forecastBetween(r.intervals, asOf, day, fallback).total * r.price
      }
      point.forecast = budget.costToDate + ahead
    }
    return point
  })
}
