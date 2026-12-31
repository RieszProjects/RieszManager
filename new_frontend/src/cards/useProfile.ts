import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/store/auth'
import { profile, type Profile } from './service'

export function useProfile() {
  const [info, setInfo] = useState<Profile>(),
    [error, setError] = useState('')
  const refresh = useCallback(async () => {
    setError('')
    try {
      setInfo(await profile())
    } catch (e) {
      setError((e as Error).message)
      void useAuth.getState().refresh()
    }
  }, [])
  useEffect(() => {
    void refresh()
    return () => {
      try {
        sessionStorage.removeItem('studio-ask')
      } catch {
        /* Storage disabled. */
      }
    }
  }, [refresh])
  const save = async (patch: Partial<Profile>) => {
    const merged = await profile(patch)
    setInfo((prev) => ({
      ...prev,
      ...merged,
      people: { ...prev?.people, ...merged.people },
      stamps: [...new Set([...(prev?.stamps ?? []), ...(merged.stamps ?? [])])],
    }))
  }
  return { info, error, refresh, save }
}
