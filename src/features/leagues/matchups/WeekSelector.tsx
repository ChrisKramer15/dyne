import { useId } from 'react'
import { stepWeek } from './matchupHelpers'
import type { SeasonInfo } from './matchupsData'

interface WeekSelectorProps {
  season: SeasonInfo
  selectedWeek: number
  onChange: (week: number) => void
}

/** Previous/next buttons plus a list of every week, with the current week marked. */
export default function WeekSelector({ season, selectedWeek, onChange }: WeekSelectorProps) {
  const selectId = useId()
  const { firstWeek, lastWeek, currentWeek } = season
  const weeks: number[] = []
  for (let w = firstWeek; w <= lastWeek; w += 1) weeks.push(w)

  return (
    <div className="week-selector">
      <button
        type="button"
        className="week-selector-button"
        aria-label="Previous week"
        disabled={selectedWeek <= firstWeek}
        onClick={() => onChange(stepWeek(selectedWeek, -1, season))}
      >
        ‹
      </button>
      <label className="week-selector-label" htmlFor={selectId}>
        Week {selectedWeek}
      </label>
      <select
        id={selectId}
        className="week-selector-select"
        value={selectedWeek}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {weeks.map((week) => (
          <option key={week} value={week}>
            {week === currentWeek ? `Week ${week} (current)` : `Week ${week}`}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="week-selector-button"
        aria-label="Next week"
        disabled={selectedWeek >= lastWeek}
        onClick={() => onChange(stepWeek(selectedWeek, 1, season))}
      >
        ›
      </button>
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">
        Week {selectedWeek}
        {selectedWeek === currentWeek ? ' (current week)' : ''}
      </span>
    </div>
  )
}
