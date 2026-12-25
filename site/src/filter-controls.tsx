import { years } from '@data/edition.json'
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import words from '@words'
import { useId } from 'react'

import {
  chooseFilter,
  CRASH_TYPES,
  FILTER_NAMES,
  type FilterState,
  INVOLVED,
  TIMES,
} from './filters'

const yearChoices = years.map((year) => ({ id: String(year), name: String(year) }))

function Choices<T extends string>({
  choices,
  name,
  onChange,
  value,
}: {
  choices: readonly { hours?: string; id: T; name: string; note?: string }[]
  name: string
  onChange: (value: readonly T[]) => void
  value: readonly T[]
}) {
  const label = useId()
  const note = useId()
  const selectedNote = choices.find((choice) => choice.note && value.includes(choice.id))
  return (
    <div>
      <h2 id={label}>{name}</h2>
      <ToggleGroup
        aria-labelledby={label}
        className="filter-chips"
        multiple
        onValueChange={(offered) => onChange(chooseFilter(value, offered))}
        value={[...value]}
      >
        {choices.map((choice) => (
          <Toggle
            aria-describedby={choice === selectedNote ? note : undefined}
            key={choice.id}
            value={choice.id}
          >
            {choice.name}
            {choice.hours && <small>{choice.hours}</small>}
          </Toggle>
        ))}
      </ToggleGroup>
      {selectedNote && (
        <p className="filter-note" id={note}>
          {selectedNote.note}
        </p>
      )}
    </div>
  )
}

export function FilterControls({
  filters,
  onChange,
}: {
  filters: FilterState
  onChange: (patch: Partial<FilterState>) => void
}) {
  return (
    <div className="filter-controls">
      <Choices
        choices={yearChoices}
        name={FILTER_NAMES.years}
        onChange={(chosen) => onChange({ years: chosen.map(Number) })}
        value={filters.years.map(String)}
      />
      <Choices
        choices={TIMES}
        name={FILTER_NAMES.times}
        onChange={(times) => onChange({ times })}
        value={filters.times}
      />
      <Choices
        choices={INVOLVED}
        name={FILTER_NAMES.involved}
        onChange={(involved) => onChange({ involved })}
        value={filters.involved}
      />
      <Choices
        choices={CRASH_TYPES}
        name={FILTER_NAMES.types}
        onChange={(types) => onChange({ types })}
        value={filters.types}
      />
      <div className="filter-switches">
        <Field className="filter-switch">
          <div>
            <FieldLabel>{FILTER_NAMES.casualtyOnly}</FieldLabel>
            <FieldDescription className="filter-note">
              {words.filters.casualty_note}
            </FieldDescription>
          </div>
          <Switch
            checked={filters.casualtyOnly}
            onCheckedChange={(casualtyOnly) => onChange({ casualtyOnly })}
          >
            <SwitchThumb />
          </Switch>
        </Field>
        <Field className="filter-switch">
          <FieldLabel>{FILTER_NAMES.includeParking}</FieldLabel>
          <Switch
            checked={filters.includeParking}
            onCheckedChange={(includeParking) => onChange({ includeParking })}
          >
            <SwitchThumb />
          </Switch>
        </Field>
      </div>
    </div>
  )
}
