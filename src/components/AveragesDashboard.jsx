import { useMemo } from 'react'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
  Legend,
} from 'recharts'
import { formatMoney, formatNumber, formatDate, formatDateShort } from '../utils/format'
import { buildIntervals, monthlyCosts, recentRate } from '../data/budget'
import {
  getConsumptionRateSeries,
  getLatestIntervalRate,
  getLifetimeAveragePerDay,
} from '../data/consumption'
import './AveragesDashboard.css'

const MONTHS = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro']

function MonthTooltip({ active, payload, advance }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const total = p.elec + p.water
  return (
    <div className="dash-tooltip">
      <div className="dash-tooltip-label">
        {p.name}
        {p.isPartial && <span className="dash-tooltip-pill">změřeno {p.measuredDays} z {p.daysInMonth ?? ''} dní</span>}
      </div>
      <div className="dash-tooltip-value">{formatMoney(Math.round(total))}</div>
      <div className="dash-tooltip-detail">⚡ {formatMoney(Math.round(p.elec))} · 💧 {formatMoney(Math.round(p.water))}</div>
      {advance > 0 && (
        <div className={`dash-tooltip-detail ${total > advance ? 'neg' : 'pos'}`}>
          {total > advance ? 'Nad zálohou o ' : 'Pod zálohou o '}
          {formatMoney(Math.round(Math.abs(total - advance)))}
        </div>
      )}
      {p.isCurrent && <div className="dash-tooltip-detail">Zbytek měsíce odhadnut podle posledních 30 dní</div>}
      {p.isPartial && !p.isCurrent && <div className="dash-tooltip-detail">Neúplný měsíc, přepočteno na celý měsíc</div>}
    </div>
  )
}

function MonthlyCostChart({ months, advance }) {
  if (months.length === 0) {
    return <p className="dash-empty">Přidejte výchozí stav a alespoň jeden odečet, ať můžeme spočítat měsíční náklady.</p>
  }
  return (
    <div className="dash-resource">
      <header className="dash-resource-head">
        <span className="dash-resource-icon" aria-hidden="true">📅</span>
        <h3 className="dash-resource-title">Náklady po měsících</h3>
        {advance > 0 && <span className="dash-resource-note">čára = měsíční záloha {formatMoney(advance)}</span>}
      </header>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={months} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="short" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis
            tickFormatter={(v) => formatNumber(v, 0, 0)}
            tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={52}
          />
          <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={<MonthTooltip advance={advance} />} />
          <Legend
            formatter={(v) => <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{v}</span>}
            iconType="circle"
            iconSize={8}
          />
          <Bar dataKey="elec" name="Elektřina" stackId="c" fill="var(--accent-electric)">
            {months.map((m) => (
              <Cell key={m.key} fillOpacity={m.isPartial ? 0.4 : 0.95} />
            ))}
          </Bar>
          <Bar dataKey="water" name="Voda" stackId="c" fill="var(--accent-water)" radius={[6, 6, 0, 0]}>
            {months.map((m) => (
              <Cell key={m.key} fillOpacity={m.isPartial ? 0.4 : 0.95} />
            ))}
          </Bar>
          {advance > 0 && (
            <ReferenceLine y={advance} stroke="var(--success)" strokeWidth={2} strokeDasharray="6 4" ifOverflow="extendDomain" />
          )}
        </BarChart>
      </ResponsiveContainer>
      <p className="dash-footnote">Světlejší sloupce jsou neúplné měsíce: rozběhnutý měsíc doplňujeme tempem posledních 30 dní, ostatní přepočítáváme ze změřených dní.</p>
    </div>
  )
}

function RateTooltip({ active, payload, unit, decimals, pricePerUnit }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="dash-tooltip">
      <div className="dash-tooltip-label">{p.label}</div>
      <div className="dash-tooltip-value">
        {formatNumber(p.ratePerDay, decimals, decimals)} {unit}/den
      </div>
      <div className="dash-tooltip-detail">
        Interval: {formatNumber(p.intervalDays, 0, 1)} dní ({p.prevLabel} → {p.label})
      </div>
      <div className="dash-tooltip-detail">{formatMoney(p.ratePerDay * pricePerUnit)}/den</div>
    </div>
  )
}

function HeadlineCard({ modifier, icon, name, unit, decimals, monthDecimals, pricePerUnit, latest, lifetime }) {
  if (!latest) {
    return (
      <article className={`dash-headline dash-headline-${modifier}`}>
        <header>
          <span className="dash-headline-icon">{icon}</span>
          <span className="dash-headline-name">{name}</span>
        </header>
        <p className="dash-empty">Přidejte výchozí stav a alespoň jeden odečet.</p>
      </article>
    )
  }

  const { ratePerDay, intervalDays, fromDate, toDate, totalConsumption } = latest
  const lifetimeRate = lifetime?.perDay ?? null
  const diffPct = lifetimeRate && lifetimeRate > 0 ? ((ratePerDay - lifetimeRate) / lifetimeRate) * 100 : null
  const trend = diffPct == null ? null : diffPct > 1 ? 'up' : diffPct < -1 ? 'down' : 'flat'
  const trendArrow = trend === 'up' ? '▲' : trend === 'down' ? '▼' : '≈'
  const intervalDaysRounded = Math.round(intervalDays)

  return (
    <article className={`dash-headline dash-headline-${modifier}`}>
      <header>
        <span className="dash-headline-icon">{icon}</span>
        <span className="dash-headline-name">{name}</span>
        <span className="dash-headline-since">Od posledního odečtu</span>
      </header>
      <div className="dash-headline-value">
        <span className="dash-headline-num">{formatNumber(ratePerDay, decimals, decimals)}</span>
        <span className="dash-headline-unit">{unit} / den</span>
      </div>
      <div className="dash-headline-meta">
        {formatDate(fromDate)} → {formatDate(toDate)} · {intervalDaysRounded} {intervalDaysRounded === 1 ? 'den' : intervalDaysRounded < 5 ? 'dny' : 'dní'} · {formatNumber(totalConsumption, decimals, decimals)} {unit}
      </div>
      <div className="dash-headline-cost">
        {formatMoney(ratePerDay * pricePerUnit)} / den
        <span className="dash-headline-sep">·</span>
        ≈ {formatMoney(ratePerDay * pricePerUnit * 30)} / měsíc
      </div>
      {lifetimeRate != null && (
        <div className={`dash-headline-trend dash-trend-${trend}`}>
          <span className="dash-trend-arrow" aria-hidden="true">{trendArrow}</span>
          {trend === 'flat'
            ? 'Stejné jako dlouhodobý průměr'
            : `${diffPct > 0 ? '+' : ''}${formatNumber(diffPct, 0, 1)} % oproti dlouhodobému průměru (${formatNumber(lifetimeRate, decimals, decimals)} ${unit}/den)`}
        </div>
      )}
    </article>
  )
}

function ResourceCharts({
  title,
  icon,
  accentVar,
  unit,
  unitLong,
  decimals,
  pricePerUnit,
  rateSeries,
}) {
  const hasRateData = rateSeries.length > 0

  return (
    <div className="dash-resource">
      <header className="dash-resource-head">
        <span className="dash-resource-icon" aria-hidden="true">
          {icon}
        </span>
        <h3 className="dash-resource-title">{title}</h3>
      </header>

      <div className="dash-charts-single">
        <div className="dash-chart-block">
          <div className="dash-chart-title">Denní spotřeba mezi odečty ({unit}/den)</div>
          {!hasRateData ? (
            <p className="dash-empty">Pro vykreslení vývoje potřebujeme alespoň dva odečty (nebo výchozí stav + odečet).</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={rateSeries} margin={{ top: 12, right: 16, left: 0, bottom: 4 }}>
                <defs>
                  <linearGradient id={`grad-${unitLong}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={`var(${accentVar})`} stopOpacity={0.5} />
                    <stop offset="100%" stopColor={`var(${accentVar})`} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} width={42} />
                <Tooltip
                  cursor={{ stroke: 'var(--border)' }}
                  content={<RateTooltip unit={unit} decimals={decimals} pricePerUnit={pricePerUnit} />}
                />
                <Line
                  type="monotone"
                  dataKey="ratePerDay"
                  stroke={`var(${accentVar})`}
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: `var(${accentVar})`, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  )
}

export function AveragesDashboard({ data }) {
  const { electricity, water, pricePerKwh, pricePerM3, initialElectricity, initialWater, initialDate } = data

  const months = useMemo(() => {
    const res = [
      { key: 'elec', intervals: buildIntervals(electricity, initialElectricity, initialDate), price: pricePerKwh },
      { key: 'water', intervals: buildIntervals(water, initialWater, initialDate), price: pricePerM3 },
    ]
    const rows = monthlyCosts(res)
    const lastKey = rows.length ? rows[rows.length - 1].key : null
    return rows.map((m) => {
      // Rozběhnutý (poslední) měsíc: změřené dny + zbytek tempem posledních 30 dní.
      // Neúplný první měsíc (před výchozím stavem): přepočet ze změřených dní.
      const full = (k) => {
        const r = res.find((x) => x.key === k)
        const measured = m.measured[k] ?? 0
        const cost = m.cost[k] ?? 0
        if (measured >= m.daysInMonth) return cost
        if (m.key === lastKey) return cost + (m.daysInMonth - measured) * recentRate(r.intervals, 30) * r.price
        return measured > 0 ? (cost / measured) * m.daysInMonth : 0
      }
      return {
        key: m.key,
        name: `${MONTHS[m.month - 1]} ${m.year}`,
        short: `${MONTHS[m.month - 1]}${m.month === 1 ? ` ${String(m.year).slice(2)}` : ''}`,
        elec: full('elec'),
        water: full('water'),
        isPartial: m.isPartial,
        isCurrent: m.key === lastKey && m.isPartial,
        measuredDays: m.measuredDays,
        daysInMonth: m.daysInMonth,
      }
    })
  }, [electricity, water, initialElectricity, initialWater, initialDate, pricePerKwh, pricePerM3])

  const advanceForChart =
    data.advanceIncludesElectricity && data.advanceIncludesWater ? data.advanceMonthly : 0

  const elecRateSeries = useMemo(() => {
    const series = getConsumptionRateSeries(electricity, initialElectricity, initialDate)
    return series.map((p) => ({ ...p, label: formatDateShort(p.date), prevLabel: formatDateShort(p.prevDate) }))
  }, [electricity, initialElectricity, initialDate])

  const waterRateSeries = useMemo(() => {
    const series = getConsumptionRateSeries(water, initialWater, initialDate)
    return series.map((p) => ({ ...p, label: formatDateShort(p.date), prevLabel: formatDateShort(p.prevDate) }))
  }, [water, initialWater, initialDate])

  const elecLatest = useMemo(
    () => getLatestIntervalRate(electricity, initialElectricity, initialDate),
    [electricity, initialElectricity, initialDate]
  )
  const waterLatest = useMemo(
    () => getLatestIntervalRate(water, initialWater, initialDate),
    [water, initialWater, initialDate]
  )
  const elecLifetime = useMemo(
    () => getLifetimeAveragePerDay(electricity, initialElectricity, initialDate),
    [electricity, initialElectricity, initialDate]
  )
  const waterLifetime = useMemo(
    () => getLifetimeAveragePerDay(water, initialWater, initialDate),
    [water, initialWater, initialDate]
  )

  return (
    <section className="dash" aria-label="Přehled průměrné spotřeby">
      <div className="dash-headlines">
        <HeadlineCard
          modifier="electric"
          icon="⚡"
          name="Elektřina"
          unit="kWh"
          decimals={2}
          monthDecimals={1}
          pricePerUnit={pricePerKwh}
          latest={elecLatest}
          lifetime={elecLifetime}
        />
        <HeadlineCard
          modifier="water"
          icon="💧"
          name="Voda"
          unit="m³"
          decimals={3}
          monthDecimals={2}
          pricePerUnit={pricePerM3}
          latest={waterLatest}
          lifetime={waterLifetime}
        />
      </div>

      <MonthlyCostChart months={months} advance={advanceForChart} />

      <div className="dash-charts">
      <ResourceCharts
        title="Elektřina"
        icon="⚡"
        accentVar="--accent-electric"
        unit="kWh"
        unitLong="kwh"
        decimals={2}
        pricePerUnit={pricePerKwh}
        rateSeries={elecRateSeries}
      />

      <ResourceCharts
        title="Voda"
        icon="💧"
        accentVar="--accent-water"
        unit="m³"
        unitLong="m3"
        decimals={3}
        pricePerUnit={pricePerM3}
        rateSeries={waterRateSeries}
      />

      </div>
    </section>
  )
}
