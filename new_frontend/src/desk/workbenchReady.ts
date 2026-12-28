import { useApp } from "@/store/app";
import { useSessions } from "@/store/sessions";
import { useUi } from "@/store/ui";

// App owns all requests. Follow the current route so a handoff waits for its destination.
function startupState() {
  const app = useApp.getState();
  const { route, subagent } = useUi.getState();
  if (!app.runnerOnline) return "运行器未连接";
  if (app.socketState === "closed") return "工作台连接中断";
  if (route.view === "project" && app.projectsLoaded && !app.projects.some((p) => p.id === route.projectId)) {
    return "没有找到这个项目";
  }
  if (route.view === "session") {
    const summary = app.sessions[route.sessionId];
    const data = useSessions.getState().data[route.sessionId];
    if (!summary && app.sessionsLoaded && data?.loaded) return "没有找到这个会话";
    if (!subagent && summary?.handedOffTo) return;
    // SubagentViewer keeps its own transcript and errors in local React state.
    if (subagent && document.querySelector(".rz-chat-body > .rz-center.dim")) return "子代理记录加载失败";
    if (!summary || !data?.loaded || !data.state) return;
    if (!document.querySelector(".rz-chat-body > :is(.rz-msg-wrap, .rz-msg-scroll-empty)")) return;
  }
  if (app.config && app.socketState === "open" && app.projectsLoaded && app.sessionsLoaded) return "ready";
}

export function watchWorkbench(ready: () => void, fail: (message: string) => void) {
  let reported = false;
  // The native App catches startup request errors internally. Forward them without
  // issuing a second request or changing the native retry behavior.
  const { loadConfig, loadSessions, loadProjects } = useApp.getState();
  const observe = (load: () => Promise<void>, message: string) => async () => {
    try {
      await load();
    } catch (cause) {
      error(message);
      throw cause;
    }
  };
  useApp.setState({
    loadConfig: observe(loadConfig, "工作台配置加载失败"),
    loadSessions: observe(loadSessions, "会话列表加载失败"),
    loadProjects: observe(loadProjects, "项目列表加载失败"),
  });
  function error(message: string) {
    if (!reported) fail(message);
    reported = true;
  }
  function check() {
    const state = startupState();
    if (state === "ready") {
      stop();
      ready();
    } else if (state) error(state);
  }

  // React commits the transcript after the stores publish the snapshot.
  const observer = new MutationObserver(check);
  observer.observe(document.getElementById("root")!, { childList: true, subtree: true });
  const unsubscribe = [useApp.subscribe(check), useUi.subscribe(check), useSessions.subscribe(check)];
  const timer = window.setTimeout(() => error("工作台加载超时"), 8000);
  function stop() {
    reported = true;
    window.clearTimeout(timer);
    observer.disconnect();
    unsubscribe.forEach((off) => off());
    useApp.setState({ loadConfig, loadSessions, loadProjects });
  }
  check();
  return stop;
}
