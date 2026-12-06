import { useMemo, useState } from 'react'
import { formatDate, formatMoney, formatNumber } from '../utils/format'
import { getConsumptionsWithEntries } from '../data/consumption'
import './EntryList.css'

const MONTH_NAMES = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']
const MONTH_SHORT = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro']
const monthKey = (iso) => String(iso).slice(0, 7)

function EntryRows({ rows, kind, unit, decimals, price, onDelete }) {
  if (rows.length === 0) return <p className="empty">V tomto měsíci žádný odečet</p>
  return (
    <ul className="entries">
      {rows.map(({ entry, consumption, isInitial }) => (
        <li key={entry.id} className={`entry entry-${kind} ${isInitial ? 'entry-initial' : ''}`}>
          <div className="entry-main">
            <span className="entry-date">{formatDate(entry.date)}</span>
            <span className="entry-state">{formatNumber(entry.value, 1, decimals)} {unit}</span>
            {isInitial ? (
              <span className="entry-consumption">výchozí stav</span>
            ) : (
              <span className="entry-consumption">+{formatNumber(consumption, 1, decimals)} {unit}</span>
            )}
            <span className="entry-cost">{isInitial ? '' : formatMoney(Math.round(consumption * price))}</span>
          </div>
          {!isInitial && (
            <button type="button" className="btn btn-danger" onClick={() => onDelete(entry.id)} title="Smazat odečet">
              ✕
            </button>
          )}
          {entry.note && !isInitial && <span className="entry-note">{entry.note}</span>}
        </li>
      ))}
    </ul>
  )
}

export function EntryList({
  electricity,
  water,
  pricePerKwh,
  pricePerM3,
  initialElectricity,
  initialWater,
  initialDate,
  onDeleteElectricity,
  onDeleteWater,
}) {
  const electricRows = useMemo(() => {
    const rows = getConsumptionsWithEntries(electricity, initialElectricity)
    const hasInitial =
      initialElectricity != null &&
      !Number.isNaN(initialElectricity) &&
      initialDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialDate)

    if (!hasInitial) return rows

    return [
      {
        entry: { id: '__initial_electricity__', date: initialDate, value: initialElectricity, note: 'Výchozí stav' },
        consumption: 0,
        isInitial: true,
      },
      ...rows,
    ]
  }, [electricity, initialElectricity, initialDate])

  const waterRows = useMemo(() => {
    const rows = getConsumptionsWithEntries(water, initialWater)
    const hasInitial =
      initialWater != null &&
      !Number.isNaN(initialWater) &&
      initialDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialDate)

    if (!hasInitial) return rows

    return [
      {
        entry: { id: '__initial_water__', date: initialDate, value: initialWater, note: 'Výchozí stav' },
        consumption: 0,
        isInitial: true,
      },
      ...rows,
    ]
  }, [water, initialWater, initialDate])

  const months = useMemo(() => {
    const keys = new Set([...electricRows, ...waterRows].map((r) => monthKey(r.entry.date)))
    return [...keys].sort().reverse().map((key) => {
      const [y, m] = key.split('-').map(Number)
      const elec = electricRows.filter((r) => monthKey(r.entry.date) === key).reverse()
      const wat = waterRows.filter((r) => monthKey(r.entry.date) === key).reverse()
      const kwh = elec.reduce((s, r) => s + r.consumption, 0)
      const m3 = wat.reduce((s, r) => s + r.consumption, 0)
      return {
        key,
        year: y,
        month: m,
        elec,
        wat,
        kwh,
        m3,
        cost: kwh * pricePerKwh + m3 * pricePerM3,
        count: elec.filter((r) => !r.isInitial).length + wat.filter((r) => !r.isInitial).length,
      }
    })
  }, [electricRows, waterRows, pricePerKwh, pricePerM3])

  const [selected, setSelected] = useState(null)
  const current = months.find((m) => m.key === selected) ?? months[0]

  return (
    <div className="entry-list">
      <h2>Historie odečtů</h2>
      <p className="entry-list-hint">Spotřeba je rozdíl oproti předchozímu odečtu. Měsíc patří odečtu podle data, kdy byl zapsán.</p>

      {months.length === 0 ? (
        <p className="empty">Žádné odečty</p>
      ) : (
        <>
          <div className="month-tabs" role="tablist" aria-label="Měsíce">
            {months.map((m, i) => {
              const showYear = i === 0 || months[i - 1].year !== m.year
              return (
                <button
                  key={m.key}
                  type="button"
                  role="tab"
                  aria-selected={m.key === current.key}
                  className={`month-tab ${m.key === current.key ? 'active' : ''}`}
                  onClick={() => setSelected(m.key)}
                >
                  <span className="month-tab-name">
                    {MONTH_SHORT[m.month - 1]}
                    {showYear && <span className="month-tab-year"> {m.year}</span>}
                  </span>
                  <span className="month-tab-cost">{formatMoney(Math.round(m.cost))}</span>
                </button>
              )
            })}
          </div>

          <div className="month-summary">
            <strong>
              {MONTH_NAMES[current.month - 1]} {current.year}
            </strong>
            <span>
              {current.count} {current.count === 1 ? 'odečet' : current.count >= 2 && current.count <= 4 ? 'odečty' : 'odečtů'}
            </span>
            <span className="ms-elec">⚡ {formatNumber(current.kwh, 0, 1)} kWh</span>
            <span className="ms-water">💧 {formatNumber(current.m3, 1, 2)} m³</span>
            <span className="ms-cost">{formatMoney(Math.round(current.cost))}</span>
          </div>

          <div className="entry-groups">
            <div className="entry-group">
              <h3>⚡ Elektřina</h3>
              <EntryRows rows={current.elec} kind="electric" unit="kWh" decimals={1} price={pricePerKwh} onDelete={onDeleteElectricity} />
            </div>
            <div className="entry-group">
              <h3>💧 Voda</h3>
              <EntryRows rows={current.wat} kind="water" unit="m³" decimals={3} price={pricePerM3} onDelete={onDeleteWater} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}
