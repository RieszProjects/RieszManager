import "@fontsource/noto-serif-sc/600.css";
import "@fontsource/cormorant-garamond/600.css";
import "./style.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Coffee,
  Flower2,
  GraduationCap,
  Landmark,
  LibraryBig,
  LogOut,
  MapPinned,
  Music,
  Search,
  Users,
  VolumeX,
  ArrowLeft,
  PanelsTopLeft,
  Plus,
} from "lucide-react";
import { setUnauthorizedHandler } from "@/api/client";
import { useAuth } from "@/store/auth";
import { employee, identity, type Profile } from "./avatar";
import { useCampus, type Person } from "./feed";
import { activity, campus } from "./network";
import { Arrival, Editor, Login, Panel, Portrait } from "./Widgets";
import { places, type Room, type Target } from "./world";
import { Talk } from "./Talk";
import { Game } from "./Game";
import { cue, effects } from "./sound";

const rooms = {
  office: BriefcaseBusiness,
  studio: GraduationCap,
  lounge: Coffee,
  archive: LibraryBig,
  garden: Flower2,
};
const stamps = {
  cat: "橘猫",
  bunny: "白兔",
  coffee: "咖啡机",
  water: "饮水机",
  printer: "打印机",
  globe: "地球仪",
};
type Stamp = keyof typeof stamps;
type Page = "projects" | "team" | "passport" | "editor" | "talk" | "monitor" | "exit" | null;
function Frame({ url, title, close }: { url: string; title: string; close?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  function exit() {
    const guard = frame.current?.contentWindow?.requestCampusExit;
    if (guard && close) guard(close);
    else close?.();
  }
  return (
    <section className="frame">
      <header>
        <strong>{title}</strong>
        {close && (
          <button onClick={exit}>
            <ArrowLeft />
            返回事务所
          </button>
        )}
      </header>
      <iframe ref={frame} src={"/screen.html?" + url} title={title} allow="microphone 'self'; fullscreen 'self'" />
    </section>
  );
}
function SearchBox({ value, change }: { value: string; change: (s: string) => void }) {
  return (
    <div className="search">
      <Search />
      <input value={value} placeholder="查找" onChange={(e) => change(e.target.value)} />
    </div>
  );
}
function screen(p: Person) {
  const query = new URLSearchParams({ session: p.sessionId });
  if (p.agentId) {
    query.set("agent", p.agentId);
    if (p.toolUseId) query.set("tool", p.toolUseId);
  }
  return query.toString();
}
function MusicButton() {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, set] = useState(false);
  const [error, fail] = useState(false);
  const play = () => {
    const el = ref.current!;
    el.volume = 0.32;
    el.play()
      .then(() => {
        fail(false);
        localStorage.setItem("office.music", "on");
      })
      .catch(() => fail(true));
  };
  useEffect(() => {
    if (localStorage.getItem("office.music") !== "on") return;
    window.addEventListener("pointerdown", play, { once: true });
    return () => window.removeEventListener("pointerdown", play);
  }, []);
  return (
    <>
      <audio
        ref={ref}
        preload="none"
        loop
        src="/noon.mp3"
        onPlay={() => {
          effects(true);
          set(true);
        }}
        onPause={() => {
          effects(false);
          set(false);
        }}
      />
      <button
        className="icon"
        title={playing ? "暂停音乐" : "播放音乐"}
        aria-label={playing ? "暂停音乐" : "播放音乐"}
        onClick={() => {
          if (playing) {
            ref.current?.pause();
            localStorage.setItem("office.music", "off");
          } else play();
        }}
      >
        {playing ? <Music /> : <VolumeX />}
      </button>
      {error && <span>播放失败</span>}
    </>
  );
}
function Campus({ profile, save }: { profile: Profile; save: (p: Profile) => void }) {
  const [chosen, choose] = useState<string | null>(null);
  const { people, projects, loading, error, online } = useCampus(chosen);
  const project = projects.find((p) => p.id === chosen) ?? projects[0];
  const pid = project?.id;
  const [room, setRoom] = useState<Room>("office");
  const [page, setPage] = useState<Page>(null);
  const [near, setNear] = useState<Target>();
  const [query, search] = useState("");
  const [person, select] = useState<Person>();
  const [url, open] = useState("");
  const [ready, setReady] = useState(false);
  const [notice, announce] = useState("");
  const [stampsGot, collect] = useState(() =>
    Object.keys(stamps).filter((k) => localStorage.getItem("stamp." + k)),
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const timer = useRef(0);
  const note = useCallback((message: string) => {
    announce(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => announce(""), 3600);
  }, []);
  const live = people.find((p) => p.id === person?.id) ?? person;
  const show = (next: Page) => {
    if (next) cue("open");
    search("");
    setPage(next);
  };
  const close = () => show(null);
  const launch = (url: string) => {
    open(url);
    setPage("monitor");
  };
  const look = (p?: Person, panel?: string) =>
    launch(p ? screen(p) + (panel ? "&panel=" + panel : "") : new URLSearchParams({ project: pid! }).toString());
  const changeRoom = (r: Room) => {
    setRoom(r);
    setNear(undefined);
    select(undefined);
    announce("");
  };
  function interact(target: Target) {
    if (target.kind === "person") {
      const who = people.find((p) => p.id === target.id);
      if (who) {
        select(who);
        show("talk");
      }
      return;
    }
    if (target.id === "projects") {
      show("projects");
      return;
    }
    if (target.id === "board") {
      show("team");
      return;
    }
    if (target.id === "files") {
      look();
      return;
    }
    const id = target.id as Stamp;
    if (!(id in stamps)) return;
    if (id === "coffee") game.current!.boost = 45;
    const fresh = !stampsGot.includes(id);
    cue(fresh ? "stamp" : "open");
    if (fresh) {
      localStorage.setItem("stamp." + id, "1");
      collect((prev) => [...prev, id]);
    }
    note((fresh ? "新印章 · " : "") + stamps[id] + (id === "coffee" ? " · 加速 45 秒" : ""));
  }
  const actions = useRef(interact);
  actions.current = interact;
  useEffect(() => {
    if (!pid || !canvas.current) return;
    setReady(false);
    choose(pid);
    setRoom("office");
    setNear(undefined);
    select(undefined);
    const g = new Game(canvas.current, profile, {
      ready: () => setReady(true),
      room: changeRoom,
      near: setNear,
      interact: (t) => actions.current(t),
      note,
    });
    game.current = g;
    return () => {
      g.stop();
      game.current = null;
      window.clearTimeout(timer.current);
      announce("");
    };
  }, [pid, note]);
  useEffect(() => {
    game.current?.sync(people);
  }, [pid, people]);
  useEffect(() => {
    if (game.current) game.current.profile = profile;
  }, [pid, profile]);
  useEffect(() => {
    if (game.current) game.current.paused = !!page;
  }, [pid, page]);
  useEffect(() => {
    const notification = (event: MessageEvent) => {
      if (event.data?.type !== "rz-open" || typeof event.data.url !== "string") return;
      const target = new URL(event.data.url, location.origin);
      const id = target.pathname.match(/^\/s\/([\w-]+)$/)?.[1];
      if (target.origin === location.origin && id && page !== "monitor") launch("session=" + id);
    };
    navigator.serviceWorker?.addEventListener("message", notification);
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (page === "monitor" && e.code === "Escape")
        document.querySelector<HTMLButtonElement>(".frame header button")?.click();
      if (page || !pid) return;
      if (e.code === "KeyM") show("projects");
      if (e.code === "KeyF") show("team");
      if (e.code === "KeyH") show("passport");
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      navigator.serviceWorker?.removeEventListener("message", notification);
    };
  }, [page, pid]);
  const avatar = (p: Person) => employee(p, profile);
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase());
  const editId = live?.id ?? "player";
  const total = Object.keys(stamps).length;
  return (
    <main className="game">
      <canvas ref={canvas} className="scene" aria-label="事务所，方向键移动，E 互动，M 选择项目，F 查找同事" />
      {pid && !ready && (
        <div className="scene-load">
          <Landmark size={44} />
        </div>
      )}
      {!pid ? (
        <div className="wait">
          {error || (loading ? "正在整理工位…" : "暂无项目")}
          <button onClick={locationReload}>刷新</button>
          <button onClick={() => launch("home=1")}>工作台</button>
          <button onClick={() => show("exit")}>退出登录</button>
        </div>
      ) : (
        <>
          <div className="hud corner">
            <button
              title="我的工牌"
              aria-label="我的工牌"
              className="badge"
              onClick={() => {
                select(undefined);
                show("editor");
              }}
            >
              <Portrait avatar={profile.player!} size={42} />
            </button>
            <button className="address" onClick={() => show("projects")} title="切换项目 (M)">
              <span>
                <i className={online ? "connected" : ""} />
                {places[room]}
              </span>
              <strong>{project.name}</strong>
              <ChevronDown size={16} />
            </button>
          </div>
          <div className="hud tools">
            <button className="icon" aria-label="工作台" title="工作台" onClick={() => launch("home=1")}>
              <PanelsTopLeft />
            </button>
            <button className="icon" title="通讯录 (F)" aria-label="通讯录" onClick={() => show("team")}>
              <Users />
            </button>
            <button className="icon" title="手册 (H)" aria-label="手册" onClick={() => show("passport")}>
              <BookOpen />
            </button>
            <MusicButton />
          </div>
          <div className="bottom">
            {notice || error || !online ? (
              <div className="notice" role="status">
                {notice || error || "正在恢复实时连接…"}
              </div>
            ) : near ? (
              <button className="notice active" onClick={() => game.current?.use()}>
                <kbd>E</kbd>
                {near.kind === "person" ? "交谈 · " : near.kind === "desk" ? "寻找 · " : ""}
                {near.label}
              </button>
            ) : null}
            <nav className="hud" aria-label="前往">
              {(Object.keys(rooms) as Room[]).map((r) => {
                const Icon = rooms[r];
                return (
                  <button
                    key={r}
                    aria-current={room === r}
                    onClick={() => {
                      if (r === "archive" && room === "archive") look();
                      else game.current?.enter(r);
                    }}
                  >
                    <Icon />
                    {places[r]}
                  </button>
                );
              })}
            </nav>
          </div>
        </>
      )}
      {page === "projects" && (
        <Panel title="项目办公室" close={close} wide>
          <SearchBox value={query} change={search} />
          <div className="rows">
            {projects
              .filter((p) => matches(p.name))
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    choose(p.id);
                    game.current?.enter("office");
                    close();
                  }}
                >
                  <Landmark />
                  <strong>{p.name}</strong>
                  <small>{p.sessionCount} 人</small>
                  {p.busy && (
                    <i className={p.waiting ? "pending" : "connected"} title={p.waiting ? "等待确认" : "工作中"} />
                  )}
                  {p.id === pid && <Check />}
                </button>
              ))}
          </div>
        </Panel>
      )}
      {page === "team" && (
        <Panel title={"通讯录 · " + people.length} close={close} wide>
          <button className="link" onClick={() => launch("new=" + encodeURIComponent(pid!))}>
            <Plus />
            新会话
          </button>
          <SearchBox value={query} change={search} />
          <div className="rows">
            {people
              .filter((p) => matches(avatar(p).name + p.title + p.harness + (p.intern ? "实习生" : "员工")))
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    close();
                    game.current?.find(p.id);
                  }}
                >
                  <Portrait avatar={avatar(p)} />
                  <div>
                    <strong>{avatar(p).name}</strong>
                    <small>
                      {p.intern ? "实习生 · " : ""}
                      {p.harness} · {activity(p)} ·{" "}
                      {
                        places[
                          game.current?.world.workers.get(p.id)?.room ??
                            (p.busy ? (p.intern ? "studio" : "office") : "lounge")
                        ]
                      }
                    </small>
                    {avatar(p).name !== p.title && <div className="topic">{p.title}</div>}
                  </div>
                  <MapPinned />
                </button>
              ))}
          </div>
        </Panel>
      )}
      {page === "passport" && (
        <Panel title="事务所手册" close={close}>
          <dl className="facts">
            <dt>移动</dt>
            <dd>点击、拖动、方向键或 WASD</dd>
            <dt>快跑</dt>
            <dd>Shift</dd>
            <dt>互动</dt>
            <dd>点击或 E</dd>
            <dt>切换项目</dt>
            <dd>M</dd>
            <dt>找人</dt>
            <dd>F</dd>
          </dl>
          <h3>
            散步集章　{stampsGot.length} / {total}
          </h3>
          <div className="stamps">
            {Object.entries(stamps).map(([id, name]) => (
              <span key={id} className={stampsGot.includes(id) ? "got" : ""}>
                {name}
              </span>
            ))}
          </div>
          {stampsGot.length === total && <p>已集齐</p>}
          <div className="line">
            <button className="link" onClick={() => show("exit")}>
              <LogOut />
              退出登录
            </button>
          </div>
        </Panel>
      )}
      {page === "exit" && (
        <Panel title="退出登录？" close={close}>
          <button className="primary full" onClick={() => void useAuth.getState().logout()}>
            退出登录
          </button>
        </Panel>
      )}
      {page === "talk" && live && (
        <Talk
          data={live}
          avatar={avatar(live)}
          close={close}
          edit={() => show("editor")}
          watch={(panel) => look(live, panel)}
        />
      )}
      {page === "editor" && (
        <Editor
          id={editId}
          initial={live ? (profile.staff[live.id] ?? { ...identity(live.id), name: "" }) : profile.player!}
          onSave={(p) => {
            save(p);
            close();
          }}
          close={close}
        />
      )}
      {page === "monitor" && (
        <Frame
          url={url}
          title={
            url.startsWith("project=")
              ? "仓库 · " + project?.name
              : url.startsWith("session=") && live
                ? avatar(live).name
                : "工作台"
          }
          close={close}
        />
      )}
    </main>
  );
}

function locationReload() {
  window.location.reload();
}
function SignedIn() {
  const [profile, save] = useState<Profile>();
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    campus<Profile>("profile", undefined, ctrl.signal)
      .then(save)
      .catch((err) => setError(err.message));
    return () => ctrl.abort();
  }, []);
  if (!profile)
    return <Arrival>{error ? <button onClick={locationReload}>{error} · 重试</button> : "正在领取工牌…"}</Arrival>;
  if (!profile.player)
    return (
      <div className="arrival">
        <Editor
          initial={{ ...identity("player"), name: "小叶", dye: 1, outfit: 0, accessory: 3 }}
          id="player"
          onSave={save}
        />
      </div>
    );
  return <Campus profile={profile} save={save} />;
}
function App() {
  const auth = useAuth();
  useEffect(() => {
    const refresh = () => void useAuth.getState().refresh();
    const receive = (e: MessageEvent) => {
      if (e.origin === location.origin && e.data?.type === "campus:auth") refresh();
    };
    refresh();
    window.addEventListener("message", receive);
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, []);
  if (auth.status !== "authenticated") return <Login />;
  return auth.totpSetupRequired ? <Frame title="设置两步验证" url="setup=1" /> : <SignedIn />;
}
setUnauthorizedHandler(() => useAuth.getState().markLoggedOut());
createRoot(document.getElementById("root")!).render(<App />);
