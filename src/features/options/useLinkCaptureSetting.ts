import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { linkCaptureEditor } from '@/app/composition/pageAccessPreferences'
import {
  LINK_CAPTURE_ORIGINS,
  LINK_CAPTURE_PERMISSIONS,
} from '@/constants/linkCapture'
import { DEFAULT_LINK_CAPTURE_SETTINGS } from '@/contexts/settings/public-api'
import type { LinkCaptureSettings } from '@/contexts/settings/public-api'
import { getSavedTabTitlePermissions } from '@/lib/browser/saved-tab-title-permissions'

const access = {
  permissions: [...LINK_CAPTURE_PERMISSIONS],
  origins: [...LINK_CAPTURE_ORIGINS],
}

export const useLinkCaptureSetting = (
  mode: 'rectangle' | 'click' = 'rectangle',
) => {
  const clickMode = mode === 'click'
  const permissions = useMemo(() => getSavedTabTitlePermissions(), [])
  const [settings, setSettings] = useState(DEFAULT_LINK_CAPTURE_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [granted, setGranted] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(
    permissions ? null : 'loadError',
  )
  const revision = useRef(0)
  useEffect(() => {
    if (!permissions) {
      return undefined
    }
    let active = true
    const refresh = async () => {
      const version = ++revision.current
      try {
        const [value, allowed] = await Promise.all([
          linkCaptureEditor.read(),
          permissions.contains(access),
        ])
        if (active && version === revision.current) {
          setSettings(value)
          setGranted(allowed)
          setLoaded(true)
          setError(null)
        }
      } catch {
        if (active && version === revision.current) {
          setLoaded(false)
          setError('loadError')
        }
      }
    }
    const refreshPermissions = () => {
      void refresh()
    }
    const unsubscribe = linkCaptureEditor.subscribe(refreshPermissions)
    permissions.onAdded.addListener(refreshPermissions)
    permissions.onRemoved.addListener(refreshPermissions)

    void refresh()
    return () => {
      active = false
      permissions.onAdded.removeListener(refreshPermissions)
      permissions.onRemoved.removeListener(refreshPermissions)
      unsubscribe()
    }
  }, [permissions])
  const update = useCallback(async (change: Partial<LinkCaptureSettings>) => {
    const version = ++revision.current
    setPending(true)
    setError(null)
    try {
      const result = await linkCaptureEditor.update(change)
      if (version !== revision.current) {
        return result.ok
      }
      if (result.ok) {
        setSettings(result.value)
        return true
      }
      if (result.reason === 'loadError') {
        setLoaded(false)
      }
      setError(result.reason)
      return false
    } finally {
      setPending(false)
    }
  }, [])
  const save = useCallback(
    async (next: Pick<LinkCaptureSettings, 'shortcut'>) =>
      update(
        clickMode
          ? { clickShortcut: next.shortcut }
          : { shortcut: next.shortcut },
      ),
    [clickMode, update],
  )
  const toggle = useCallback(
    async (enabled: boolean) => {
      if (!permissions) {
        return
      }
      setPending(true)
      setError(null)
      try {
        if (enabled) {
          // This must be the first awaited browser call in the user's click.
          const allowed = await permissions.request(access)
          if (!allowed || !(await permissions.contains(access))) {
            setGranted(false)
            setError('permissionError')
            return
          }
          setGranted(true)
        }
        await update(clickMode ? { clickEnabled: enabled } : { enabled })
      } catch {
        setError('permissionError')
      } finally {
        setPending(false)
      }
    },
    [clickMode, permissions, update],
  )
  return {
    settings,
    enabled: (clickMode ? settings.clickEnabled : settings.enabled) && granted,
    shortcut: clickMode ? settings.clickShortcut : settings.shortcut,
    disabled: !permissions || !loaded || pending,
    error,
    toggle,
    save,
  }
}
