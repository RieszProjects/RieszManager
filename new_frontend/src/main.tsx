import '@fontsource-variable/inter'
import '@fontsource/noto-serif-sc/600.css'
import './studio.css'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { setUnauthorizedHandler } from '@/api/client'
import { useAuth } from '@/store/auth'
import { Login } from './cards'
import { Folio } from './Folio'
import { Play } from './world/play'
import { Stage } from './Stage'
import { Studio } from './Studio'

function Entrance() {
  const [game] = useState(() => new Play(() => {}))
  const status = useAuth((s) => s.status),
    setup = useAuth((s) => s.totpSetupRequired)
  useEffect(() => {
    setUnauthorizedHandler(() => void useAuth.getState().refresh())
    void useAuth.getState().refresh()
  }, [])
  if (status === 'authenticated' && !setup) return <Studio />
  return (
    <>
      {status !== 'loading' && <Stage game={game} anonymous overlay="login" profile={{ askEnabled: false }} />}
      {status === 'authenticated' ? (
        <Folio
          page={{ title: '两步验证', params: { setup: '1' } }}
          opened
          close={() => void useAuth.getState().refresh()}
        />
      ) : (
        <main className="veil login">
          {status === 'loading' ? (
            <span className="title">常青事务所</span>
          ) : (
            <div className="pass">
              <Login />
            </div>
          )}
        </main>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Entrance />)
