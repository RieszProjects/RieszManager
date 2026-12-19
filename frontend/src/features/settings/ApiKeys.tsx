/** Settings → model APIs: subscription logins, shared provider keys and DSH-specific Providers. */
import { Button } from "@mui/material";
import { CircleCheck, CircleDashed, KeyRound, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "@/api/client";
import type { ProviderKey, SubscriptionLogin } from "@/api/types";
import { toast } from "@/store/ui";
import { KeyRow } from "./CredentialKey";

export interface ApiKeysListing {
  providers: ProviderKey[];
  subscriptions: SubscriptionLogin[];
}

const LOGIN_COMMAND: Record<string, string> = {
  anthropic: "claude auth login",
  openai: "codex login",
  gemini: "agy acp --login",
  minimax: "mcode login --region cn",
};

const LOGIN_REGION_HINT: Record<string, string> = {
  minimax: "（国际区账号用 --region global）",
};

// A cold mcode probe can spend 20 s starting, then wait for process cleanup and
// the backend proxy. Leave room for those before aborting the browser request.
const LOAD_TIMEOUT_MS = 45_000;

interface ApiKeysSectionProps {
  data: ApiKeysListing | null;
  setData: Dispatch<SetStateAction<ApiKeysListing | null>>;
  onOpenDshProviders: () => void;
}

export function ApiKeysSection({ data, setData, onOpenDshProviders }: ApiKeysSectionProps) {
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [attempt, setAttempt] = useState(0);
  // A key change supersedes a refresh that was already in flight.
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    const requestRevision = revision.current;
    const isCurrent = () => active && revision.current === requestRevision;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
    setLoadError(null);
    setRefreshing(true);
    api<ApiKeysListing>("credentials", { signal: controller.signal }).then((next) => {
      if (!isCurrent()) return;
      setData(next);
    }).catch((err) => {
      if (!isCurrent()) return;
      const message = controller.signal.aborted ? "加载登录状态超时" : (err as Error).message;
      setLoadError(message);
      toast(message, "error");
    }).finally(() => {
      window.clearTimeout(timeout);
      if (active) setRefreshing(false);
    });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt, setData]);

  if (!data) {
    return <div className="rz-center">{loadError
      ? <Button size="small" variant="outlined" disabled={refreshing} onClick={() => setAttempt((n) => n + 1)}>重试</Button>
      : <LoaderCircle size={20} className="spin" />}</div>;
  }

  return (
    <div className="rz-settings-block">
      {loadError && (
        <div className="rz-settings-row" role="alert">
          <span className="dim">刷新失败，当前显示上次结果：{loadError}</span>
          <Button size="small" variant="outlined" disabled={refreshing} onClick={() => setAttempt((n) => n + 1)}>重试</Button>
        </div>
      )}
      <div className="rz-settings-title">订阅</div>
      {data.subscriptions.map((subscription) => (
        <div key={subscription.provider} className="rz-settings-row">
          <div>
            <div className="rz-settings-title">
              {subscription.loggedIn ? <CircleCheck size={16} className="ok" /> : <CircleDashed size={16} />} {subscription.label}
            </div>
            <div className="dim">{subscription.loggedIn
              ? `已登录${subscription.plan ? ` · ${subscription.plan}` : ""}`
              : <>未登录：在服务器上运行 <span className="mono">{LOGIN_COMMAND[subscription.provider]}</span>{LOGIN_REGION_HINT[subscription.provider] ?? ""}</>}</div>
          </div>
        </div>
      ))}

      <div className="rz-settings-title" style={{ marginTop: 10 }}><KeyRound size={17} /> API key</div>
      {data.providers.map((provider) => (
        <KeyRow
          key={provider.id}
          p={provider}
          onChanged={(providers) => {
            revision.current += 1;
            setData((current) => current ? { ...current, providers } : current);
          }}
        />
      ))}

      <div className="rz-settings-title" style={{ marginTop: 10 }}>DSH 专属服务商</div>
      <p className="dim">仅 DeepSeek Harness 使用；每个服务商共享 API key 和模型。</p>
      <div>
        <Button size="small" variant="outlined" onClick={onOpenDshProviders}>管理 DSH 服务商</Button>
      </div>
    </div>
  );
}
