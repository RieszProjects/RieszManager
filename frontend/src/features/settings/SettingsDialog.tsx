/** Settings: two-factor authentication, signed-in devices, login history, notifications. */
import { Button, Dialog, DialogContent, IconButton, MenuItem, Switch, Tab, Tabs, TextField } from "@mui/material";
import { Archive, ArrowLeft, Download, Glasses, ListTree, LoaderCircle, LogOut, Mic, MonitorSmartphone, ShieldCheck, ShieldOff, X } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/api/client";
import { copyText } from "@/lib/clipboard";
import { clockTime } from "@/lib/format";
import { getLastMicLabel, getMicChoice, listMicrophones, onLastMicChange, resolveMicLabel, setMicChoice } from "@/lib/microphone";
import { installFallbackHint, usePwaInstall } from "@/lib/pwaInstall";
import { DollSettings } from "@/features/doll/DollSettings";
import { ApiKeysSection, type ApiKeysListing } from "./ApiKeys";
import { DshProvidersPage } from "./DshProviders";
import { ConfirmDialog } from "./ConfirmDialog";
import { PushSetting } from "./PushSetting";
import { ToolsSettings } from "./ToolsSettings";
import { CompactionSettings } from "./CompactionSettings";
import { useIsMobile } from "@/lib/useIsMobile";
import { useApp } from "@/store/app";
import { useAuth } from "@/store/auth";
import { toast, useUi } from "@/store/ui";

interface Security {
  username: string;
  totpEnabled: boolean;
  totpRequired: boolean;
  recoveryCodesLeft: number;
  sessions: { id: number; current: boolean; createdAt: string; lastSeen: string; ip: string; userAgent: string }[];
  attempts: { at: string; ip: string; stage: string; success: boolean; userAgent: string }[];
}

function describeAgent(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "未知系统";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "浏览器";
  return `${browser} · ${os}`;
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="rz-settings-block">
      <div className="rz-settings-title">恢复码</div>
      <p className="dim">每个恢复码只能使用一次。请妥善保存，它们只会显示这一次。</p>
      <div className="rz-recovery-grid mono">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="rz-row-gap">
        <Button variant="outlined" onClick={async () => (await copyText(codes.join("\n"))) && toast("已复制", "success")}>复制</Button>
        <Button variant="contained" onClick={onDone}>我已保存</Button>
      </div>
    </div>
  );
}

/** Anything other than a 6-digit code is taken for a recovery code (with or without its dash). */
const isRecoveryCode = (code: string) => !/^\d{6}$/.test(code.trim());

function TotpSection({ data, reload }: { data: Security; reload: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState("");
  const [busy, setBusy] = useState(false);
  const refreshAuth = useAuth((s) => s.refresh);

  const begin = async () => {
    setBusy(true);
    try {
      const res = await api<{ secret: string; uri: string }>("account/totp/setup", { method: "POST" });
      const qr = await QRCode.toDataURL(res.uri, { margin: 1, width: 220, color: { dark: "#15181a", light: "#e8e2d4" } });
      setSetup({ ...res, qr });
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await api<{ recoveryCodes: string[] }>("account/totp/confirm", { body: { code } });
      // The sign-in state is refreshed once the codes have been saved: when two-factor setup is required,
      // refreshing it now would close this dialog and take the codes with it.
      setCodes(res.recoveryCodes);
      setSetup(null);
      setCode("");
      reload();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await api("account/totp/disable", { body: { code: disableCode, recovery: isRecoveryCode(disableCode) } });
      setDisableCode("");
      toast("已关闭两步验证", "success");
      reload();
      void refreshAuth();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    setBusy(true);
    try {
      const res = await api<{ recoveryCodes: string[] }>("account/recovery/regenerate", { body: { code: disableCode, recovery: isRecoveryCode(disableCode) } });
      setCodes(res.recoveryCodes);
      setDisableCode("");
      reload();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (codes) return <RecoveryCodes codes={codes} onDone={() => { setCodes(null); void refreshAuth(); }} />;

  if (setup) {
    return (
      <div className="rz-settings-block">
        <div className="rz-settings-title">设置验证器</div>
        <p className="dim">用 Google Authenticator、1Password、Aegis 等应用扫描二维码，然后输入生成的 6 位验证码。</p>
        <div className="rz-totp-setup">
          <img src={setup.qr} alt="TOTP 二维码" />
          <div>
            <div className="dim">无法扫码时手动输入密钥：</div>
            <button type="button" className="rz-secret mono" onClick={async () => (await copyText(setup.secret)) && toast("已复制密钥", "success")}>
              {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
            </button>
            <TextField fullWidth placeholder="6 位验证码" value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              slotProps={{ htmlInput: { inputMode: "numeric", className: "rz-otp-input small" } }} sx={{ mt: 1.5 }} />
            <div className="rz-row-gap">
              <Button variant="contained" disabled={code.length !== 6 || busy} onClick={confirm}>启用</Button>
              <Button variant="outlined" onClick={() => setSetup(null)}>取消</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rz-settings-block">
      <div className="rz-settings-title">
        {data.totpEnabled ? <ShieldCheck size={17} className="ok" /> : <ShieldOff size={17} className="warn" />}
        两步验证 {data.totpEnabled ? "已启用" : "未启用"}
      </div>
      {data.totpEnabled ? (
        <>
          <p className="dim">剩余恢复码 {data.recoveryCodesLeft} 个</p>
          <TextField fullWidth placeholder="验证码或恢复码" value={disableCode} onChange={(e) => setDisableCode(e.target.value.slice(0, 16))} />
          <div className="rz-row-gap">
            <Button variant="outlined" disabled={!disableCode || busy} onClick={regenerate}>重新生成恢复码</Button>
            {!data.totpRequired && <Button variant="outlined" color="error" disabled={!disableCode || busy} onClick={disable}>关闭两步验证</Button>}
          </div>
        </>
      ) : (
        <>
          <p className="dim">登录时除密码外还需要验证器中的动态验证码。</p>
          <Button variant="contained" disabled={busy} onClick={begin}>开始设置</Button>
        </>
      )}
    </div>
  );
}

function DevicesSection({ data, reload }: { data: Security; reload: () => void }) {
  const revoke = async (id?: number) => {
    try {
      const res = await api<{ revoked: number }>("account/sessions/revoke", { body: id === undefined ? {} : { id } });
      toast(`已退出 ${res.revoked} 个设备`, "success");
      reload();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };
  return (
    <div className="rz-settings-block">
      <div className="rz-settings-title"><MonitorSmartphone size={17} /> 已登录的设备</div>
      <div className="rz-device-list">
        {data.sessions.map((s) => (
          <div key={s.id} className="rz-device">
            <div>
              <div>{describeAgent(s.userAgent)} {s.current && <span className="rz-tag">当前</span>}</div>
              <div className="dim mono">{s.ip} · 最近活动 {clockTime(s.lastSeen)}</div>
            </div>
            {!s.current && <Button size="small" variant="outlined" color="error" onClick={() => void revoke(s.id)}>退出</Button>}
          </div>
        ))}
      </div>
      {data.sessions.length > 1 && <Button variant="outlined" color="error" onClick={() => void revoke()}>退出其他所有设备</Button>}
      <div className="rz-settings-title" style={{ marginTop: 22 }}>最近的登录尝试</div>
      <div className="rz-attempts">
        {data.attempts.map((a, i) => (
          <div key={i} className={`rz-attempt${a.success ? "" : " fail"}`}>
            <span>{clockTime(a.at)}</span>
            <span className="mono">{a.ip}</span>
            <span>{a.stage === "totp" ? "验证码" : "密码"}{a.success ? "通过" : "失败"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Which microphone the voice input uses on this device (see lib/microphone). */
function MicrophoneSetting() {
  const [choice, setChoice] = useState(getMicChoice);
  const [rawDevices, setRawDevices] = useState<MediaDeviceInfo[]>([]);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [lastMic, setLastMic] = useState(getLastMicLabel);
  useEffect(() => {
    const load = () => {
      void navigator.mediaDevices.enumerateDevices().then(setRawDevices).catch(() => undefined);
      void listMicrophones().then(setDevices).catch(() => undefined);
    };
    load();
    navigator.mediaDevices.addEventListener?.("devicechange", load);
    const offLast = onLastMicChange(() => {
      setLastMic(getLastMicLabel());
      load();
    });
    return () => {
      navigator.mediaDevices.removeEventListener?.("devicechange", load);
      offLast();
    };
  }, []);
  const known = choice === "auto" || choice === "system" || devices.some((d) => d.deviceId === choice);
  const effectiveChoice = known ? choice : "auto";
  const preview = resolveMicLabel(rawDevices, effectiveChoice);
  const activeHint = preview ? `当前设备：${preview}` : lastMic ? `上次使用：${lastMic}` : "";
  return (
    <div className="rz-settings-row">
      <div>
        <div className="rz-settings-title" style={{ whiteSpace: "nowrap" }}><Mic size={17} /> 语音输入的麦克风</div>
        {activeHint && <div className="dim">{activeHint}</div>}
      </div>
      <TextField
        select
        size="small"
        className="rz-settings-select"
        value={effectiveChoice}
        onChange={(e) => {
          setChoice(e.target.value);
          setMicChoice(e.target.value);
        }}
      >
        <MenuItem value="auto">自动（不用蓝牙耳机）</MenuItem>
        <MenuItem value="system">跟随系统</MenuItem>
        {devices.map((d) => <MenuItem key={d.deviceId} value={d.deviceId}>{d.label}</MenuItem>)}
      </TextField>
    </div>
  );
}

function InstallSetting() {
  const promptEvent = usePwaInstall((s) => s.promptEvent);
  const installed = usePwaInstall((s) => s.installed);
  const trigger = usePwaInstall((s) => s.trigger);
  const hint = installed
    ? "已作为独立应用安装"
    : promptEvent
      ? "添加到桌面或主屏幕，以独立窗口运行"
      : installFallbackHint(navigator.userAgent, navigator.maxTouchPoints);
  return (
    <div className="rz-settings-row">
      <div>
        <div className="rz-settings-title"><Download size={17} /> 安装应用</div>
        <div className="dim">{hint}</div>
      </div>
      {promptEvent && !installed && (
        <Button variant="outlined" onClick={() => void trigger()}>安装</Button>
      )}
    </div>
  );
}

function GeneralSection() {
  const config = useApp((s) => s.config);
  const seniorMode = useUi((s) => s.seniorMode);
  const setSeniorMode = useUi((s) => s.setSeniorMode);
  const showArchived = useUi((s) => s.showArchived);
  const setShowArchived = useUi((s) => s.setShowArchived);
  const foldTurns = useUi((s) => s.foldTurns);
  const setFoldTurns = useUi((s) => s.setFoldTurns);
  const logout = useAuth((s) => s.logout);
  return (
    <div className="rz-settings-block">
      <PushSetting />
      <InstallSetting />
      <div className="rz-settings-row">
        <div>
          <div className="rz-settings-title"><Glasses size={17} /> 老年模式</div>
          <div className="dim">放大常用按钮，将语音与发送移至输入框右上角（只影响这台设备）</div>
        </div>
        <Switch checked={seniorMode} onChange={(e) => setSeniorMode(e.target.checked)} />
      </div>
      <div className="rz-settings-row">
        <div>
          <div className="rz-settings-title"><Archive size={17} /> 显示已归档的会话和项目</div>
          <div className="dim">只影响这台设备上的列表</div>
        </div>
        <Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
      </div>
      <div className="rz-settings-row">
        <div>
          <div className="rz-settings-title"><ListTree size={17} /> 折叠已完成轮次的执行细节</div>
          <div className="dim">只影响这台设备上的对话展示</div>
        </div>
        <Switch checked={foldTurns} onChange={(e) => setFoldTurns(e.target.checked)} />
      </div>
      {config?.transcription && Boolean(navigator.mediaDevices?.enumerateDevices) && <MicrophoneSetting />}
      <CompactionSettings />
      <DollSettings />
      <div className="rz-settings-row">
        <div>
          <div className="rz-settings-title">工作区</div>
          <div className="dim mono">{config?.workspaceRoot ?? "—"}</div>
        </div>
      </div>
      <div className="rz-settings-row">
        <div>
          <div className="rz-settings-title">账号</div>
          <div className="dim">{config?.username}</div>
        </div>
        <Button variant="outlined" color="error" startIcon={<LogOut size={15} />} onClick={() => void logout()}>退出登录</Button>
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const setOpen = useUi((s) => s.setSettingsOpen);
  const forced = useAuth((s) => s.totpSetupRequired);
  const logout = useAuth((s) => s.logout);
  const isMobile = useIsMobile();
  const [tab, setTab] = useState(0);
  const [showDshProviders, setShowDshProviders] = useState(false);
  const [apiBackBlocked, setApiBackBlocked] = useState(false);
  const [apiDirty, setApiDirty] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState<"close" | "back" | null>(null);
  const [data, setData] = useState<Security | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [apiListing, setApiListing] = useState<ApiKeysListing | null>(null);

  const reload = useCallback(() => {
    setLoadFailed(false);
    api<Security>("account/security").then(setData).catch((err) => {
      setLoadFailed(true);
      toast((err as Error).message, "error");
    });
  }, []);

  useEffect(() => {
    if (open || forced) reload();
  }, [open, forced, reload]);

  const visible = open || forced;
  const activeTab = forced ? 3 : tab;
  const dshOpen = showDshProviders && activeTab === 1 && !forced;
  const dshBusy = dshOpen && apiBackBlocked;
  useEffect(() => {
    if (!visible || forced) {
      setShowDshProviders(false);
      setApiBackBlocked(false);
      setApiDirty(false);
      setConfirmLeave(null);
    }
  }, [visible, forced]);
  useEffect(() => {
    if (!apiDirty) setConfirmLeave(null);
  }, [apiDirty]);

  const requestCloseSettings = () => {
    if (forced || dshBusy) return;
    if (dshOpen && apiDirty) setConfirmLeave("close");
    else setOpen(false);
  };

  const requestBackToApi = () => {
    if (apiBackBlocked) return;
    if (apiDirty) {
      setConfirmLeave("back");
      return;
    }
    setShowDshProviders(false);
    setApiBackBlocked(false);
  };

  const discardAndLeave = () => {
    if (apiBackBlocked) return;
    const action = confirmLeave;
    setConfirmLeave(null);
    if (action === "close") setOpen(false);
    else if (action === "back") {
      setShowDshProviders(false);
      setApiBackBlocked(false);
    }
  };

  return (
    <>
    <Dialog open={visible} onClose={requestCloseSettings} fullScreen={isMobile} fullWidth maxWidth={dshOpen ? "md" : "sm"}>
      <div className="rz-settings-head">
        {dshOpen ? (
          <span className="display rz-settings-head-title">
            <IconButton size="small" aria-label="返回模型 API" onClick={requestBackToApi} disabled={apiBackBlocked}><ArrowLeft size={19} /></IconButton>
            DSH 专属服务商
          </span>
        ) : (
          <span className="display">{forced ? "请先启用两步验证" : "设置"}</span>
        )}
        {forced
          ? <IconButton size="small" onClick={() => void logout()} aria-label="退出登录"><LogOut size={17} /></IconButton>
          : <IconButton size="small" onClick={requestCloseSettings} aria-label="关闭" disabled={dshBusy}><X size={18} /></IconButton>}
      </div>
      {!forced && !dshOpen && (
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ px: 2, borderBottom: "1px solid var(--line)" }}>
          <Tab label="通用" />
          <Tab label="模型 API" />
          <Tab label="工具" />
          <Tab label="安全" />
          <Tab label="设备" />
        </Tabs>
      )}
      <DialogContent sx={{ pt: 2.5 }}>
        {activeTab === 0 && <GeneralSection />}
        {activeTab === 1 && (dshOpen
          ? <DshProvidersPage onBackBlockedChange={setApiBackBlocked} onDirtyChange={setApiDirty} />
          : <ApiKeysSection data={apiListing} setData={setApiListing} onOpenDshProviders={() => setShowDshProviders(true)} />)}
        {activeTab === 2 && <ToolsSettings />}
        {activeTab === 3 && data && <TotpSection data={data} reload={reload} />}
        {activeTab === 4 && data && <DevicesSection data={data} reload={reload} />}
        {(activeTab === 3 || activeTab === 4) && !data && (
          <div className="rz-center">
            {loadFailed ? <Button variant="outlined" size="small" onClick={reload}>重试</Button> : <LoaderCircle size={20} className="spin" />}
          </div>
        )}
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={confirmLeave !== null}
      title="放弃未保存的修改？"
      confirmLabel="放弃修改"
      cancelLabel="继续编辑"
      destructive
      confirmDisabled={dshBusy}
      onCancel={() => setConfirmLeave(null)}
      onConfirm={discardAndLeave}
    >
      <p className="dim" style={{ margin: 0 }}>离开后，本次修改将丢失。</p>
      {dshBusy && <p className="dim" role="status" style={{ margin: "8px 0 0" }}>正在处理请求，请等待完成。</p>}
    </ConfirmDialog>
    </>
  );
}
