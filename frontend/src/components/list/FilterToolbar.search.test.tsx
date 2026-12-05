import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { FilterToolbar, SEARCH_PAUSE_MS } from './FilterToolbar'
import { replaceAddress } from '@/lib/hooks/use-url-filters'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function Harness({ onSearch }: { onSearch: (value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <FilterToolbar
      label="Test filters"
      search={{
        id: 'test-search',
        value,
        onChange: (next) => {
          onSearch(next)
          setValue(next)
        },
        placeholder: 'Search',
      }}
      onClearAll={() => setValue('')}
    />
  )
}

describe('FilterToolbar search box', () => {
  it('shows each letter at once but searches once typing pauses', () => {
    vi.useFakeTimers()
    const onSearch = vi.fn()
    render(<Harness onSearch={onSearch} />)
    const box = screen.getByLabelText('Search') as HTMLInputElement
    for (const text of ['a', 'an', 'ana']) fireEvent.change(box, { target: { value: text } })
    expect(box.value).toBe('ana')
    expect(onSearch).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(SEARCH_PAUSE_MS)
    })
    expect(onSearch).toHaveBeenCalledTimes(1)
    expect(onSearch).toHaveBeenCalledWith('ana')
  })

  it('searches at once on Enter or when the box is cleared', () => {
    vi.useFakeTimers()
    const onSearch = vi.fn()
    render(<Harness onSearch={onSearch} />)
    const box = screen.getByLabelText('Search')
    fireEvent.change(box, { target: { value: 'ben' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSearch).toHaveBeenLastCalledWith('ben')
    fireEvent.change(box, { target: { value: '' } })
    expect(onSearch).toHaveBeenLastCalledWith('')
    act(() => {
      vi.advanceTimersByTime(SEARCH_PAUSE_MS * 2)
    })
    expect(onSearch).toHaveBeenCalledTimes(2)
  })
})

describe('replaceAddress', () => {
  it('changes the address in the browser without the router', () => {
    const router = { replace: vi.fn() }
    replaceAddress(router, '/faculty/users?q=ana')
    expect(window.location.pathname + window.location.search).toBe('/faculty/users?q=ana')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
