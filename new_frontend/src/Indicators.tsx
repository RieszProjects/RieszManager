import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { Bag } from './journal'

export function useCaption(duration: number) {
  const [text, set] = useState('')
  useEffect(() => {
    if (!text) return
    const timeout = setTimeout(() => set(''), duration)
    return () => clearTimeout(timeout)
  }, [text, duration])
  return [text, set] as const
}

type Props = { title: string; finding: string; pending: number; online: boolean; open: () => void }

export function Indicators({ title, finding, pending, online, open }: Props) {
  const split = title.lastIndexOf(' · ')
  return (
    <>
      <Bag count={pending} open={open} />
      {!online && (
        <span className="offline" title="正在重连">
          <WifiOff />
        </span>
      )}
      {title && (
        <div className="title" key={title}>
          {split >= 0 ? (
            <>
              <span>{title.slice(0, split)}</span>
              <span>{title.slice(split)}</span>
            </>
          ) : (
            title
          )}
        </div>
      )}
      {finding && (
        <div className="finding" role="status">
          {finding}
        </div>
      )}
    </>
  )
}
