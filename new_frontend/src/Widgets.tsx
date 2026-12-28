import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Dice5, Feather, X } from "lucide-react";
import { useAuth } from "@/store/auth";
import { accents, cuts, dye, identity, outfit, skin, type Avatar, type Profile } from "./avatar";
import { campus } from "./network";
import { portrait, costumes } from "./actors";

export function Panel({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = ref.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  return (
    <dialog
      className={wide ? "panel wide" : "panel"}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close?.();
      }}
      aria-label={title}
    >
      <div className="paper">
        <header>
          <h2>{title}</h2>
          {close && (
            <button className="icon" aria-label="关闭" onClick={close}>
              <X />
            </button>
          )}
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Portrait({ avatar, size = 54 }: { avatar: Avatar; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!.getContext("2d")!;
    let stale = false;
    void costumes.then(() => {
      if (!stale) {
        c.clearRect(0, 0, 124, 180);
        portrait(c, avatar, 62, 171, 156, 1);
      }
    });
    return () => {
      stale = true;
    };
  }, [avatar]);
  return <canvas ref={ref} className="portrait" width={124} height={180} style={{ height: size }} />;
}

export function Arrival({ children }: { children: ReactNode }) {
  return (
    <main className="arrival">
      <section className="paper welcome">
        <div className="seal">
          <Feather size={26} />
        </div>
        <div className="brand">R I E S Z　·　O F F I C E</div>
        <h1>常青事务所</h1>
        {children}
      </section>
    </main>
  );
}
export function Login() {
  const auth = useAuth();
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const otp = auth.status === "totp";
  return (
    <Arrival>
      {auth.status === "loading" ? (
        <p>正在连接…</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setBusy(true);
            setError("");
            try {
              if (otp) await auth.verify(String(data.get("code")), recovery);
              else
                await auth.login(String(data.get("username")), String(data.get("password")), data.has("remember"));
            } catch (err) {
              setError((err as Error).message);
              if (otp) void auth.refresh();
            } finally {
              setBusy(false);
            }
          }}
        >
          {otp ? (
            <>
              <label>
                {recovery ? "恢复码" : "两步验证码"}
                <input
                  required
                  name="code"
                  autoComplete="one-time-code"
                  inputMode={recovery ? "text" : "numeric"}
                />
              </label>
              <div className="line">
                <button type="button" onClick={() => setRecovery(!recovery)}>
                  使用{recovery ? "验证码" : "恢复码"}
                </button>
                <button type="button" onClick={() => void auth.logout()}>
                  返回登录
                </button>
              </div>
            </>
          ) : (
            <>
              <label>
                用户名
                <input required name="username" autoComplete="username" />
              </label>
              <label>
                密码
                <input required name="password" type="password" autoComplete="current-password" />
              </label>
              <label className="line">
                <input name="remember" type="checkbox" defaultChecked />
                保持登录
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary full" disabled={busy}>
            {busy ? "正在验证…" : otp ? "验证" : "登录"}
            <ArrowRight />
          </button>
        </form>
      )}
    </Arrival>
  );
}
export function Editor({
  id,
  initial,
  onSave,
  close,
}: {
  id: string;
  initial: Avatar;
  onSave: (profile: Profile) => void;
  close?: () => void;
}) {
  const [a, set] = useState(initial);
  const [error, setError] = useState("");
  const [saving, start] = useState(false);
  function options(key: "hair" | "accessory", title: string, items: string[]) {
    return (
      <div className="line options">
        {title}
        <button
          aria-label={"上一种" + title}
          onClick={() => set({ ...a, [key]: (a[key] + items.length - 1) % items.length })}
        >
          <ChevronLeft />
        </button>
        <span>{items[a[key] % items.length]}</span>
        <button aria-label={"下一种" + title} onClick={() => set({ ...a, [key]: (a[key] + 1) % items.length })}>
          <ChevronRight />
        </button>
      </div>
    );
  }
  function colors(key: "skin" | "dye" | "outfit", title: string, items: string[]) {
    return (
      <div className="line palette">
        {title}
        {items.map((col, i) => (
          <button
            key={col}
            aria-label={title + (i + 1)}
            aria-pressed={a[key] === i}
            style={{ backgroundColor: col }}
            onClick={() => set({ ...a, [key]: i })}
          >
            {a[key] === i && <Check size={15} />}
          </button>
        ))}
      </div>
    );
  }
  return (
    <Panel
      title={!close ? "制作工牌" : id === "player" ? "我的工牌" : "员工工牌"}
      close={saving ? undefined : close}
    >
      <div className="line profile">
        <div className="photo">
          <Portrait size={108} avatar={a} />
        </div>
        <label>
          {id === "player" ? "姓名" : "别名"}
          <input
            placeholder="自动"
            value={a.name}
            maxLength={14}
            onChange={(e) => set({ ...a, name: e.target.value })}
          />
          <button className="link" onClick={() => set(identity(String(Math.random())))}>
            <Dice5 />
            随机形象
          </button>
        </label>
      </div>
      {options("hair", "造型", cuts)}
      {colors("dye", "发色", dye)}
      {colors("skin", "肤色", skin)}
      {colors("outfit", "服装", outfit)}
      {options("accessory", "配饰", accents)}
      {error && <p role="alert">{error}</p>}
      <button
        disabled={saving || (id === "player" && !a.name.trim())}
        className="primary full"
        onClick={async () => {
          start(true);
          setError("");
          try {
            onSave(await campus<Profile>("profile", { id, avatar: { ...a, name: a.name.trim() } }));
          } catch (err) {
            setError((err as Error).message);
            start(false);
          }
        }}
      >
        {saving ? "保存中…" : close ? "保存" : "开始上班"}
        <Check />
      </button>
    </Panel>
  );
}
