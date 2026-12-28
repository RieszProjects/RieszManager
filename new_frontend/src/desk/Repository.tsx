import { ThemeProvider, useMediaQuery, type Theme } from '@mui/material'
import { FileText, Files, FolderGit2, GitBranch, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/api/client'
import type { Project } from '@/api/types'
import { FileTree } from '@/features/files/FileTree'
import { FileViewer } from '@/features/files/FileViewer'
import { useUi } from '@/store/ui'
import './repository.css'

function Changes({ project }: { project: Project }) {
  const files = Object.entries(project.git?.changes ?? {})
  const open = useUi((s) => s.openFile)
  if (!files.length) {
    return (
      <div className="repo-empty">
        <Files size={42} strokeWidth={1.2} />
        未选择文件
      </div>
    )
  }
  return (
    <section className="repo-changes">
      <h2>
        工作区改动 <span>{files.length}</span>
      </h2>
      {files.map(([path, status]) => (
        <button
          key={path}
          type="button"
          disabled={path.endsWith('/') || status === 'D'}
          onClick={() => open({ project: project.id, path })}
        >
          <FileText size={16} />
          <span className="mono">{path}</span>
          <span className="rz-git">{status}</span>
        </button>
      ))}
    </section>
  )
}

export function Repository({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const preview = useRef<HTMLElement>(null)
  const selected = useUi((s) => s.file)
  const split = useMediaQuery('(min-width: 720px)')

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<{ project: Project }>(`projects/${encodeURIComponent(projectId)}`, { signal: controller.signal })
      .then(({ project }) => {
        if (!controller.signal.aborted) setProject(project)
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message)
      })
    return () => controller.abort()
  }, [projectId, attempt])

  // Limit the native dialog's portal and aria-hidden siblings to the preview column.
  // On phones keep its full-screen behavior, focus management and native Back handling.
  const viewerTheme = useCallback(
    (theme: Theme): Theme =>
      split
        ? {
            ...theme,
            components: {
              ...theme.components,
              MuiDialog: {
                ...theme.components?.MuiDialog,
                defaultProps: {
                  container: () => preview.current!,
                  hideBackdrop: true,
                  disableScrollLock: true,
                  disableEnforceFocus: true,
                  disableAutoFocus: true,
                  'aria-modal': false,
                  'aria-label': '文件预览',
                  transitionDuration: 0,
                },
              },
            },
          }
        : theme,
    [split],
  )

  if (error)
    return (
      <div className="rz-center dim">
        {error}
        <button type="button" className="rz-btn" onClick={() => setAttempt(attempt + 1)}>
          重试
        </button>
      </div>
    )
  if (!project)
    return (
      <div className="rz-center">
        <LoaderCircle className="spin" />
      </div>
    )
  if (!project.filesAllowed) return <div className="rz-center dim">此项目不允许浏览文件</div>

  return (
    <div className="repo">
      <aside aria-label="项目目录">
        <header>
          <FolderGit2 size={21} />
          <div>
            <h1 className="clamp-1" title={project.path}>
              {project.name}
            </h1>
            <div className="mono clamp-1 dim" title={project.path}>
              {project.path}
            </div>
          </div>
        </header>
        {project.git?.branch && (
          <div className="repo-branch">
            <GitBranch size={14} />
            <span className="mono clamp-1">{project.git.branch}</span>
          </div>
        )}
        <FileTree projectId={projectId} changes={project.git?.changes} />
      </aside>
      <main ref={preview} aria-label="文件预览">
        {split && !selected && <Changes project={project} />}
        <ThemeProvider theme={viewerTheme}>
          <FileViewer />
        </ThemeProvider>
      </main>
    </div>
  )
}
