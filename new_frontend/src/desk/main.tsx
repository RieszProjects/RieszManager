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
import "./desk.css";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { LoaderCircle } from "lucide-react";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import { setUnauthorizedHandler } from "@/api/client";
import { Toaster } from "@/components/Toaster";
import { SettingsDialog } from "@/features/settings/SettingsDialog";
import { setupBackStack } from "@/lib/backStack";
import { listenForNotificationClicks } from "@/lib/push";
import { useAuth } from "@/store/auth";
import { useUi } from "@/store/ui";
import { OfficeBridge } from "./OfficeBridge";
import { Repository } from "./Repository";
import { deskTheme } from "./theme";

const params = new URLSearchParams(location.search);
const setup = params.get("setup") === "1";
const repository = params.get("project");
const workbench = !setup && !repository;

function startWorkbench() {
  const sessionId = params.get("session");
  const projectId = params.get("new");
  const agentId = params.get("agent") || undefined;
  const toolUseId = params.get("tool") || null;
  const ui = useUi.getState();
  // Match the native pathname before the first render, including Back after a drawer closes.
  if (sessionId && /^[A-Za-z0-9_-]+$/.test(sessionId)) {
    // Keep embedded layout choices local to this frame, including manual expansion.
    useUi.setState({
      desktopLeftCollapsed: true,
      toggleDesktopLeft: () => useUi.setState((s) => ({ desktopLeftCollapsed: !s.desktopLeftCollapsed })),
    });
    ui.navigate({ view: "session", sessionId }, true);
    if (agentId || toolUseId) {
      ui.openSubagent({ sessionId, agentId, toolUseId, title: params.get("title") ?? "", cwd: null, projectId: null });
    }
  } else if (projectId) {
    ui.navigate({ view: "project", projectId }, true);
  } else {
    ui.navigate({ view: "home" }, true);
  }

  listenForNotificationClicks();
  // Reuse an existing registration. The standalone push handler never intercepts fetches.
  if ("serviceWorker" in navigator && "PushManager" in window) {
    void navigator.serviceWorker.getRegistration("/").then((existing) =>
      existing ?? navigator.serviceWorker.register("/push-sw.js")
    ).catch(() => undefined);
  }
}

// Files and required TOTP setup don't need the workbench's live session subscriptions.
function Standalone() {
  const status = useAuth((s) => s.status);
  const required = useAuth((s) => s.totpSetupRequired);
  useEffect(() => {
    setUnauthorizedHandler(() => useAuth.getState().markLoggedOut());
    void useAuth.getState().refresh();
  }, []);
  if (status !== "authenticated") return <div className="rz-boot"><LoaderCircle className="spin" /></div>;
  return (
    <>
      {required ? <SettingsDialog /> : !setup && repository && <Repository projectId={repository} />}
      <Toaster />
    </>
  );
}

// The preloaded archive survives closing. Its previews use the host's Back
// entry so a hidden file cannot consume the next visit's navigation.
if (!repository || parent === window || !params.has("fold")) setupBackStack();
if (workbench) startWorkbench();

const root = createRoot(document.getElementById("root")!);
const unmount = () => root.unmount();
root.render(
  <ThemeProvider theme={deskTheme}>
    <CssBaseline />
    <OfficeBridge workbench={workbench} setup={setup} unmount={unmount} />
    {workbench ? <App /> : <Standalone />}
  </ThemeProvider>,
);
