'use client'

import { useState } from 'react'
import { AI_VISION_API_KEY_SETTING } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** The key for a separate sheet-reading provider. It is stored encrypted and never shown again. */
export function VisionKeyField({ disabled, onSaved }: { disabled: boolean; onSaved: () => void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const store = async (next: string, done: string) => {
    setBusy(true)
    setMessage('')
    try {
      await api.setSetting(AI_VISION_API_KEY_SETTING, next)
      setValue('')
      setMessage(done)
      onSaved()
    } catch (error) {
      setMessage(describeMutationError(error, 'Unable to save the key'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={AI_VISION_API_KEY_SETTING}>Sheet reading API key (only with a separate base URL)</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={AI_VISION_API_KEY_SETTING}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          disabled={disabled || busy}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Paste the sheet reading provider's key"
        />
        <Button
          type="button"
          className="shrink-0"
          disabled={disabled || busy || !value.trim()}
          onClick={() => void store(value.trim(), 'Key saved. It is stored encrypted and never shown again.')}
        >
          Save key
        </Button>
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          disabled={disabled || busy}
          onClick={() => void store('', 'Key cleared.')}
        >
          Clear
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        A separate base URL needs its own key: the assistant&rsquo;s key is never sent to another provider.
      </p>
      {message && (
        <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">
          {message}
        </p>
      )}
    </div>
  )
}
