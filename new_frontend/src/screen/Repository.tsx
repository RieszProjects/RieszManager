import { Button, ThemeProvider, type Theme } from "@mui/material";
import { FileText, FolderGit2, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { Project } from "@/api/types";
import { FileTree } from "@/features/files/FileTree";
import { FileViewer } from "@/features/files/FileViewer";
import { useIsMobile } from "@/lib/useIsMobile";
import { useUi } from "@/store/ui";
import { theme } from "@/theme/theme";

// Keep the viewer’s portal, focus and scroll lock local to the preview column.
const previewTheme: Theme = {
  ...theme,
  components: {
    ...theme.components,
    MuiDialog: {
      ...theme.components?.MuiDialog,
      defaultProps: {
        container: () => document.getElementById("screen-preview")!,
        hideBackdrop: true,
        disableEnforceFocus: true,
        disableAutoFocus: true,
        disableScrollLock: true,
        "aria-modal": false,
      },
    },
  },
};

export default function Repository({ projectId }: { projectId: string }) {
  const mobile = useIsMobile();
  const selected = useUi((s) => Boolean(s.file));
  const [project, setProject] = useState<Project>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    api<{ project: Project }>(`projects/${encodeURIComponent(projectId)}`, { signal: ctrl.signal })
      .then(({ project }) => {
        if (!project?.exists) setError("项目不存在");
        else if (!project.filesAllowed) setError("此项目不允许浏览文件");
        else setProject(project);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [projectId, attempt]);

  if (error)
    return (
      <div role="alert" className="rz-boot">
        {error}
        <Button
          variant="outlined"
          onClick={() => {
            setError("");
            setAttempt((n) => n + 1);
          }}
        >
          重试
        </Button>
      </div>
    );
  if (!project)
    return (
      <div role="status" className="rz-boot" aria-label="正在加载项目">
        <LoaderCircle className="spin" />
      </div>
    );

  return (
    <main className={mobile ? "screen-files mobile" : "screen-files"}>
      <aside>
        <header>
          <FolderGit2 size={18} />
          <span className="clamp-1">{project.name}</span>
          {project.git?.branch && <span className="clamp-1 mono dim">{project.git.branch}</span>}
        </header>
        <FileTree projectId={projectId} changes={project.git?.changes} />
      </aside>
      <section id="screen-preview" aria-label="文件预览">
        {!selected && !mobile && (
          <div className="rz-boot">
            <FileText size={32} />
            未选择文件
          </div>
        )}
        <ThemeProvider theme={mobile ? theme : previewTheme}>
          <FileViewer />
        </ThemeProvider>
      </section>
    </main>
  );
}
