import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SectionNameField, YearLevelSelect, splitSectionName } from './SectionNameField'

afterEach(cleanup)

function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <SectionNameField value={value} onChange={setValue} />
      <output data-testid="value">{value}</output>
    </>
  )
}

describe('SectionNameField', () => {
  it('builds the name from the two lists', () => {
    render(<Harness />)
    expect(screen.getAllByRole('option', { name: /^Section \d$/ })).toHaveLength(7)
    fireEvent.change(screen.getByLabelText('Year level'), { target: { value: '4' } })
    expect(screen.getByTestId('value')).toHaveTextContent('')
    fireEvent.change(screen.getByLabelText('Section number'), { target: { value: '7' } })
    expect(screen.getByTestId('value')).toHaveTextContent('4-7')
  })

  it('opens an existing "4-1" on the lists and other names as text', () => {
    render(<Harness initial="4-1" />)
    expect(screen.getByLabelText('Year level')).toHaveValue('4')
    expect(screen.getByLabelText('Section number')).toHaveValue('1')
    cleanup()
    render(<Harness initial="A" />)
    expect(screen.getByLabelText('Section')).toHaveValue('A')
  })

  it('still lets a different name be typed', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Type another name' }))
    fireEvent.change(screen.getByLabelText('Section'), { target: { value: 'Irregular' } })
    expect(screen.getByTestId('value')).toHaveTextContent('Irregular')
  })

  it('reads the year and section from a name', () => {
    expect(splitSectionName(' 3 - 2 ')).toEqual({ year: '3', number: '2' })
    expect(splitSectionName('A')).toBeNull()
  })
})

describe('YearLevelSelect', () => {
  it('keeps an older year outside the list as a choice', () => {
    render(<YearLevelSelect id="y" value="6" onChange={() => undefined} />)
    expect(screen.getByRole('combobox')).toHaveValue('6')
    expect(screen.getAllByRole('option')).toHaveLength(7)
  })
})
