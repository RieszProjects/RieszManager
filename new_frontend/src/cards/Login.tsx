import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, IdCard, KeyRound, LockKeyhole, UserRound } from "lucide-react";
import { ApiError } from "@/api/client";
import { useAuth } from "@/store/auth";
import { Portrait } from "./Portrait";
import "./login.css";

function Laurel() {
  return (
    <svg className="pass-laurel" viewBox="0 0 92 42" fill="currentColor" aria-hidden="true">
      <path d="M2 23h31c20 0 37-6 54-17" fill="none" stroke="currentColor" />
      <path
        d="M30 23Q17 22 14 16Q25 16 30 23 M31 23Q17 24 14 30Q25 30 31 23
      M45 22Q32 21 28 12Q40 13 45 22 M45 22Q32 24 29 33Q41 32 45 22
      M59 19Q48 17 45 7Q56 9 59 19 M59 19Q47 23 46 34Q57 30 59 19
      M73 14Q64 12 63 2Q73 5 73 14 M73 14Q63 19 63 29Q73 25 73 14
      M78 11Q83 3 91 3Q87 10 78 11"
      />
      <circle cx="4" cy="23" r="2.5" />
    </svg>
  );
}

function Credentials({ totp }: { totp: boolean }) {
  const { notice, setNotice, login, verify, refresh, logout } = useAuth.getState();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState(totp ? null : notice);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const otp = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!totp) setNotice(null);
  }, [totp, setNotice]);
  useEffect(() => {
    if (!busy) otp.current?.focus();
  }, [busy, recovery]);

  async function submit(value = code, back = false) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      if (back) await logout();
      else if (totp) await verify(value, recovery);
      else await login(username, password, remember);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败，请重试");
      if (err instanceof ApiError && err.code === "pending_expired") {
        setNotice(err.message);
        await refresh();
      }
      if (err instanceof ApiError && err.status > 0 && err.status < 500) setCode("");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const valid = totp ? (recovery ? !!code.trim() : code.length === 6) : !!username && !!password;
  return (
    <form
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
      }}
    >
      <fieldset disabled={busy}>
        {totp ? (
          <>
            <label className="pass-prompt" htmlFor="pass-code">
              <KeyRound size={17} />
              {recovery ? "恢复码" : "验证器中的 6 位验证码"}
            </label>
            <input
              id="pass-code"
              ref={otp}
              autoComplete="one-time-code"
              inputMode={recovery ? "text" : "numeric"}
              placeholder={recovery ? "xxxxx-xxxxx" : "000000"}
              value={code}
              onChange={(e) => {
                const next = recovery
                  ? e.target.value.slice(0, 16)
                  : e.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(next);
                if (!recovery && next.length === 6) void submit(next);
              }}
            />
            <div className="pass-links">
              <button
                type="button"
                className="icon"
                onClick={() => {
                  setRecovery(!recovery);
                  setCode("");
                  setError(null);
                }}
              >
                {recovery ? "使用验证码" : "使用恢复码"}
              </button>
              <button type="button" className="icon" onClick={() => void submit("", true)}>
                返回登录
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="pass-input">
              <UserRound size={18} aria-hidden />
              <input
                name="username"
                aria-label="用户名"
                placeholder="用户名"
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="pass-input">
              <LockKeyhole size={18} aria-hidden />
              <input
                name="password"
                aria-label="密码"
                placeholder="密码"
                autoComplete="current-password"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="icon"
                aria-label={show ? "隐藏密码" : "显示密码"}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <label className="pass-remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              在此设备上保持登录
            </label>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <button className="pass-scan" type="submit" disabled={!valid}>
          <IdCard size={21} />
          {busy ? "验证中…" : totp ? "验证入园" : "刷卡入园"}
        </button>
      </fieldset>
    </form>
  );
}

export function Login() {
  const status = useAuth((s) => s.status);
  return (
    <section className="id-card studio-pass" data-status={status}>
      <div className="pass-clip" aria-hidden="true" />
      <h1>
        Riesz Studio
        <i aria-hidden="true" />
      </h1>
      <div className="pass-seal">
        <Laurel />
        <div className="id-photo">
          <Portrait look="10001260" />
        </div>
        <Laurel />
      </div>
      <Credentials key={status} totp={status === "totp"} />
    </section>
  );
}
