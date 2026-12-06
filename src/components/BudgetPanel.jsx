import { useMemo, useState } from 'react'
import {
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import { formatMoney, formatNumber, formatDate } from '../utils/format'
import { buildIntervals, computeBudget, cumulativeSeries, addDays, toISODay } from '../data/budget'
import { DatePicker } from './DatePicker'
import './BudgetPanel.css'

const roundKc = (v) => formatMoney(Math.round(v / 10) * 10)
const perDayKc = (v) => formatMoney(Math.round(v))

function dayWord(n) {
  return n === 1 ? 'den' : n >= 2 && n <= 4 ? 'dny' : 'dní'
}

function CumulativeTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const cost = p.actual ?? p.forecast
  const diff = p.advance - cost
  return (
    <div className="dash-tooltip">
      <div className="dash-tooltip-label">{formatDate(p.date)}</div>
      <div className="dash-tooltip-detail">Zálohy: {roundKc(p.advance)}</div>
      <div className="dash-tooltip-detail">
        {p.actual != null ? 'Spotřebováno' : 'Odhad spotřeby'}: {roundKc(cost)}
      </div>
      <div className={`dash-tooltip-value ${diff >= 0 ? 'pos' : 'neg'}`}>
        {diff >= 0 ? 'Rezerva ' : 'Chybí '}
        {roundKc(Math.abs(diff))}
      </div>
    </div>
  )
}

function BudgetSettings({ data, onSave, onClose }) {
  const [amount, setAmount] = useState(String(data.advanceMonthly ?? ''))
  const [start, setStart] = useState(data.billingStart || data.initialDate || toISODay(new Date()))
  const [elec, setElec] = useState(data.advanceIncludesElectricity)
  const [water, setWater] = useState(data.advanceIncludesWater)

  const submit = (e) => {
    e.preventDefault()
    const n = parseFloat(String(amount).replace(/\s/g, '').replace(',', '.'))
    onSave({
      advanceMonthly: Number.isNaN(n) || n < 0 ? 0 : n,
      billingStart: start,
      advanceIncludesElectricity: elec,
      advanceIncludesWater: water,
    })
    onClose()
  }

  return (
    <form className="budget-settings" onSubmit={submit}>
      <label className="budget-field">
        <span>Měsíční záloha (Kč)</span>
        <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="budget-field">
        <span>Začátek zúčtovacího období</span>
        <DatePicker id="billing-start" value={start} onChange={setStart} />
      </label>
      <fieldset className="budget-field budget-checks">
        <span>Záloha pokrývá</span>
        <label><input type="checkbox" checked={elec} onChange={(e) => setElec(e.target.checked)} /> ⚡ elektřinu</label>
        <label><input type="checkbox" checked={water} onChange={(e) => setWater(e.target.checked)} /> 💧 vodu</label>
      </fieldset>
      <div className="budget-settings-actions">
        <button type="submit" className="btn btn-primary">Uložit</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Zrušit</button>
      </div>
    </form>
  )
}

export function BudgetPanel({ data, onSaveSettings }) {
  const [editing, setEditing] = useState(false)

  const resources = useMemo(
    () => [
      {
        key: 'elec',
        intervals: buildIntervals(data.electricity, data.initialElectricity, data.initialDate),
        price: data.pricePerKwh,
        covered: data.advanceIncludesElectricity,
      },
      {
        key: 'water',
        intervals: buildIntervals(data.water, data.initialWater, data.initialDate),
        price: data.pricePerM3,
        covered: data.advanceIncludesWater,
      },
    ],
    [data]
  )

  const budget = useMemo(
    () =>
      computeBudget({
        resources,
        advanceMonthly: data.advanceMonthly,
        billingStart: data.billingStart || data.initialDate,
      }),
    [resources, data.advanceMonthly, data.billingStart, data.initialDate]
  )

  const series = useMemo(() => cumulativeSeries(budget, resources), [budget, resources])

  const monthTicks = useMemo(() => {
    if (!budget) return []
    const ticks = []
    const { start, end } = budget.period
    for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      ticks.push(d.getTime())
    }
    return ticks
  }, [budget])

  if (!budget) {
    return (
      <section className="budget section" aria-label="Zálohy a vyúčtování">
        <div className="budget-head">
          <h2>Zálohy a vyúčtování</h2>
          <button type="button" className="btn btn-ghost" onClick={() => setEditing((v) => !v)}>
            ⚙ Nastavit zálohy
          </button>
        </div>
        {editing ? (
          <BudgetSettings data={data} onSave={onSaveSettings} onClose={() => setEditing(false)} />
        ) : (
          <p className="dash-empty">
            Zadejte výchozí stav měřidel, aspoň jeden odečet a měsíční zálohu. Pak tu uvidíte, jestli se vejdete do vyúčtování.
          </p>
        )}
      </section>
    )
  }

  const overpay = budget.projectedBalance >= 0
  const reserveOk = budget.balanceToDate >= 0
  const paceRatio = budget.allowedPerDay > 0 ? budget.currentCostPerDay / budget.allowedPerDay : null
  const paceOk = paceRatio != null && paceRatio <= 1
  const lastDay = addDays(budget.period.end, -1)
  const elecRes = budget.perResource.find((r) => r.key === 'elec')
  const waterRes = budget.perResource.find((r) => r.key === 'water')
  const covers = [data.advanceIncludesElectricity && 'elektřinu', data.advanceIncludesWater && 'vodu'].filter(Boolean).join(' a ')

  return (
    <section className="budget section" aria-label="Zálohy a vyúčtování">
      <div className="budget-head">
        <div>
          <h2>Zálohy a vyúčtování</h2>
          <p className="budget-sub">
            Období {formatDate(budget.period.start)} – {formatDate(lastDay)} · záloha {roundKc(budget.advanceMonthly)}/měsíc na {covers} · data k {formatDate(budget.asOf)}
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => setEditing((v) => !v)}>
          ⚙ {editing ? 'Zavřít' : 'Upravit'}
        </button>
      </div>

      {editing && <BudgetSettings data={data} onSave={onSaveSettings} onClose={() => setEditing(false)} />}

      <div className={`budget-verdict ${overpay ? 'ok' : 'bad'}`}>
        <span className="budget-verdict-label">Odhad vyúčtování na konci období</span>
        <span className="budget-verdict-value">
          {overpay ? 'Přeplatek' : 'Nedoplatek'} ≈ {roundKc(Math.abs(budget.projectedBalance))}
        </span>
        <span className="budget-verdict-detail">
          Celkem odhadem {roundKc(budget.projectedTotal)} proti zálohám {roundKc(budget.yearlyAdvance)} za rok
        </span>
      </div>

      <div className="budget-stats">
        <div className="budget-stat">
          <span className="budget-stat-label">Zálohy za {budget.elapsedDays} {dayWord(budget.elapsedDays)}</span>
          <span className="budget-stat-value">{roundKc(budget.advancesToDate)}</span>
        </div>
        <div className="budget-stat">
          <span className="budget-stat-label">Spotřebováno</span>
          <span className="budget-stat-value">{roundKc(budget.costToDate)}</span>
          <span className="budget-stat-detail">
            {elecRes && `⚡ ${roundKc(elecRes.costToDate)}`}
            {elecRes && waterRes && ' · '}
            {waterRes && `💧 ${roundKc(waterRes.costToDate)}`}
          </span>
        </div>
        <div className={`budget-stat ${reserveOk ? 'pos' : 'neg'}`}>
          <span className="budget-stat-label">{reserveOk ? 'Rezerva k dnešku' : 'Chybí k dnešku'}</span>
          <span className="budget-stat-value">
            {reserveOk ? '+' : '−'}
            {roundKc(Math.abs(budget.balanceToDate))}
          </span>
        </div>
      </div>

      {budget.remainingDays > 0 && budget.allowedPerDay != null && (
        <div className="budget-pace">
          <div className="budget-pace-text">
            <span>
              Teď utrácíte <strong>{perDayKc(budget.currentCostPerDay)}/den</strong>
              <span className="budget-muted"> (posledních 30 dní)</span>
            </span>
            <span>
              Do konce období ({budget.remainingDays} {dayWord(budget.remainingDays)}) si můžete dovolit{' '}
              <strong className={paceOk ? 'pos' : 'neg'}>
                {budget.allowedPerDay > 0 ? `${perDayKc(budget.allowedPerDay)}/den` : 'nic – zálohy jsou vyčerpané'}
              </strong>
            </span>
          </div>
          {paceRatio != null && (
            <div className="budget-pace-bar" role="img" aria-label={`Aktuální tempo je ${formatNumber(paceRatio * 100, 0, 0)} % povoleného`}>
              <div
                className={`budget-pace-fill ${paceOk ? 'ok' : 'bad'}`}
                style={{ width: `${Math.min(100, paceRatio * 100)}%` }}
              />
              <span className="budget-pace-pct">{formatNumber(paceRatio * 100, 0, 0)} % limitu</span>
            </div>
          )}
        </div>
      )}

      <div className="budget-chart">
        <div className="dash-chart-title">Průběh období: zálohy vs. náklady (kumulativně)</div>
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="grad-actual" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent-electric)" stopOpacity={0.45} />
                <stop offset="100%" stopColor="var(--accent-electric)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              ticks={monthTicks}
              tickFormatter={(t) => new Date(t).toLocaleDateString('cs-CZ', { month: 'short' })}
              tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={6}
            />
            <YAxis
              tickFormatter={(v) => `${Math.round(v / 1000)} tis.`}
              tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={52}
            />
            <Tooltip content={<CumulativeTooltip />} cursor={{ stroke: 'var(--border)' }} />
            <ReferenceLine
              x={budget.asOf.getTime()}
              stroke="var(--text-muted)"
              strokeDasharray="2 4"
              label={{ value: 'poslední odečet', fill: 'var(--text-muted)', fontSize: 11, position: 'insideTopRight' }}
            />
            <Line type="linear" dataKey="advance" stroke="var(--success)" strokeWidth={2} dot={false} name="Zálohy" />
            <Area type="monotone" dataKey="actual" stroke="var(--accent-electric)" strokeWidth={2.5} fill="url(#grad-actual)" dot={false} connectNulls={false} />
            <Line type="monotone" dataKey="forecast" stroke="var(--accent-electric)" strokeWidth={2} strokeDasharray="6 5" dot={false} connectNulls={false} />
          </ComposedChart>
        </ResponsiveContainer>
        <div className="budget-legend">
          <span><i className="lg lg-adv" /> zaplacené zálohy</span>
          <span><i className="lg lg-act" /> skutečné náklady</span>
          <span><i className="lg lg-fc" /> odhad do konce období</span>
        </div>
      </div>

      <p className="dash-footnote">
        Odhad zbytku období: {budget.usesLastYear ? 'kde máme loňská data za stejné dny, bereme je (zohlední sezónu); jinde ' : ''}
        průměr posledních 30 dní. Zálohy počítáme poměrně ke dnům ({roundKc(budget.yearlyAdvance)} za rok). Ceny v nastavení
        níže; stálé platby a poplatky dodavatele appka nezná.
      </p>
    </section>
  )
}
