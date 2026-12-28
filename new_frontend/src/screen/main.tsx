import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/600-italic.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "@fontsource/noto-serif-sc/400.css";
import "@fontsource/noto-serif-sc/600.css";
import "@fontsource-variable/jetbrains-mono";
import "@/theme/global.css";
import "@/theme/components.css";
import "./screen.css";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { LoaderCircle } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { setUnauthorizedHandler } from "@/api/client";
import { Toaster } from "@/components/Toaster";
import { setupBackStack } from "@/lib/backStack";
import { useAuth } from "@/store/auth";
import { useUi } from "@/store/ui";
import { theme } from "@/theme/theme";
import { useNotes } from "@/features/notes/store";
import { ExitGuard } from "./ExitGuard";
import { readTarget } from "./target";

const Manager = lazy(() => import("./Manager"));
const Repository = lazy(() => import("./Repository"));
const Setup = lazy(() =>
  import("@/features/settings/SettingsDialog").then((m) => ({ default: m.SettingsDialog })),
);

const target = readTarget(new URLSearchParams(location.search), useUi.getState().route);
setupBackStack();
if (target.view === "app") {
  const { route, subagent, panel } = target;
  const ui = useUi.getState();
  ui.navigate(route, true);
  if (route.view === "session") {
    useUi.setState({ desktopLeftCollapsed: true });
    if (subagent) ui.openSubagent(subagent);
    if (panel === "notes") useNotes.getState().openNote();
    if (panel === "schedule") ui.setScheduleSession(route.sessionId);
  }
} else {
  if (target.view === "project") useUi.setState({ route: target });
  setUnauthorizedHandler(() => useAuth.getState().markLoggedOut());
  void useAuth.getState().refresh();
}

if (window.matchMedia("(pointer: coarse)").matches) {
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
}

const loading = (
  <div className="rz-boot" role="status" aria-label="正在加载">
    <LoaderCircle className="spin" />
  </div>
);

function Screen() {
  const status = useAuth((s) => s.status);
  const required = useAuth((s) => Boolean(s.totpSetupRequired));
  const notify =
    status === "anonymous" ||
    status === "totp" ||
    (status === "authenticated" && (target.view === "setup") !== required);

  useEffect(() => {
    if (notify && window.parent !== window) window.parent.postMessage({ type: "campus:auth" }, location.origin);
  }, [notify]);

  // App performs its own authentication refresh, including standalone deep links.
  if (target.view === "app") {
    const tasks = target.panel === "tasks" && target.route.view === "session" ? target.route.sessionId : undefined;
    return <Manager tasks={tasks} />;
  }
  if (status === "loading") return loading;
  if (notify)
    return (
      <div className="rz-boot" role="status">
        {status === "authenticated" ? "正在更新登录状态…" : "请重新登录"}
      </div>
    );
  if (target.view === "setup") return <Setup />;
  if (target.view === "project") return <Repository projectId={target.projectId} />;
  return (
    <div className="rz-boot" role="alert">
      无效的页面地址
    </div>
  );
}

createRoot(document.getElementById("root")!, {
  onUncaughtError(error) {
    console.error(error);
    const root = document.getElementById("root")!;
    root.className = "rz-boot";
    root.textContent = "页面加载失败";
    const retry = document.createElement("button");
    retry.className = "rz-btn";
    retry.textContent = "重试";
    retry.onclick = () => location.reload();
    root.append(retry);
  },
}).render(
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <Suspense fallback={loading}>
      <Screen />
    </Suspense>
    <ExitGuard />
    {target.view !== "app" && <Toaster />}
  </ThemeProvider>,
);
