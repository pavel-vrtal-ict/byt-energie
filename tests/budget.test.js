import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildIntervals, computeBudget, monthlyCosts, billingPeriodFor, parseDay, consumptionBetween } from '../src/data/budget.js'

const near = (a, b, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

test('intervaly a rozpočet spotřeby do dnů', () => {
  const iv = buildIntervals([{ date: '2026-01-11', value: 110 }, { date: '2026-01-21', value: 130 }], 100, '2026-01-01')
  assert.equal(iv.length, 2)
  near(iv[0].perDay, 1, 1e-9)
  near(iv[1].perDay, 2, 1e-9)
  near(consumptionBetween(iv, parseDay('2026-01-06'), parseDay('2026-01-16')), 5 + 10, 1e-9)
})

test('bez výchozího stavu nic nepočítá', () => {
  assert.deepEqual(buildIntervals([{ date: '2026-01-11', value: 110 }], null, '2026-01-01'), [])
  assert.deepEqual(buildIntervals([{ date: '2026-01-11', value: 110 }], 100, null), [])
})

test('pokles měřidla nevede k záporné spotřebě, stejné datum se přeskočí', () => {
  const iv = buildIntervals([{ date: '2026-01-11', value: 90 }, { date: '2026-01-11', value: 95 }], 100, '2026-01-01')
  assert.equal(iv.length, 1)
  assert.equal(iv[0].consumption, 0)
})

test('zúčtovací období se posouvá po letech', () => {
  const p = billingPeriodFor('2026-03-06', parseDay('2027-05-01'))
  assert.equal(p.start.getFullYear(), 2027)
  assert.equal(p.start.getMonth(), 2)
  const q = billingPeriodFor('2026-03-06', parseDay('2026-03-06'))
  assert.equal(q.start.getFullYear(), 2026)
  assert.equal(billingPeriodFor(null, parseDay('2026-03-06')), null)
})

test('konstantní spotřeba přesně na zálohu → bilance 0', () => {
  // 365denní období, záloha 3650/měs = 43800/rok = 120 Kč/den; spotřeba 20 kWh/den × 6 Kč
  const iv = buildIntervals([{ date: '2026-07-01', value: 20 * 181 }], 0, '2026-01-01')
  const b = computeBudget({ resources: [{ key: 'e', intervals: iv, price: 6, covered: true }], advanceMonthly: 3650, billingStart: '2026-01-01' })
  near(b.costToDate, 120 * 181)
  near(b.balanceToDate, 0)
  near(b.projectedBalance, 0)
  near(b.allowedPerDay, 120)
})

test('nezahrnutá voda se nepočítá, nulová záloha vrací null', () => {
  const e = buildIntervals([{ date: '2026-02-01', value: 31 }], 0, '2026-01-01')
  const w = buildIntervals([{ date: '2026-02-01', value: 31 }], 0, '2026-01-01')
  const b = computeBudget({ resources: [{ key: 'e', intervals: e, price: 1, covered: true }, { key: 'w', intervals: w, price: 100, covered: false }], advanceMonthly: 100, billingStart: '2026-01-01' })
  near(b.costToDate, 31)
  assert.equal(computeBudget({ resources: [{ key: 'e', intervals: e, price: 1, covered: true }], advanceMonthly: 0, billingStart: '2026-01-01' }), null)
})

test('sezónnost: rok stará data se použijí pro odhad', () => {
  // první rok 10/den v lednu, jinak 1/den; druhý rok jsme v prosinci → leden odhad z loňska
  const entries = [{ date: '2026-02-01', value: 310 }, { date: '2026-12-01', value: 310 + 303 }]
  const iv = buildIntervals(entries, 0, '2026-01-01')
  const b = computeBudget({ resources: [{ key: 'e', intervals: iv, price: 1, covered: true }], advanceMonthly: 100, billingStart: '2026-01-01' })
  assert.equal(b.usesLastYear, false) // období 2026, žádný loňský rok
  near(b.forecastRest, 31 * 1)
})

test('měsíce: neúplné se označí', () => {
  const iv = buildIntervals([{ date: '2026-04-15', value: 100 }], 0, '2026-03-06')
  const m = monthlyCosts([{ key: 'e', intervals: iv, price: 1 }])
  assert.deepEqual(m.map((x) => x.key), ['2026-03', '2026-04'])
  assert.equal(m[0].isPartial, true)
  assert.equal(m[0].measured.e, 26)
})

test('sezónnost: v dalším roce se odhad bere z loňska', () => {
  const entries = [{ date: '2026-02-01', value: 310 }, { date: '2027-01-10', value: 310 + 343 }]
  const iv = buildIntervals(entries, 0, '2026-01-01')
  const b = computeBudget({ resources: [{ key: 'e', intervals: iv, price: 1, covered: true }], advanceMonthly: 100, billingStart: '2026-01-01' })
  assert.equal(b.usesLastYear, true)
  assert.equal(b.remainingDays, 356)
  near(b.forecastRest, 22 * 10 + 334 * 1)
  near(b.costToDate, 9)
})
