/** Settings → model APIs: subscription logins, shared provider keys and DSH-specific Providers. */
import { Button } from "@mui/material";
import { CircleCheck, CircleDashed, KeyRound, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/api/client";
import type { ProviderKey, SubscriptionLogin } from "@/api/types";
import { toast } from "@/store/ui";
import { KeyRow } from "./CredentialKey";

interface Listing {
  providers: ProviderKey[];
  subscriptions: SubscriptionLogin[];
}

const LOGIN_COMMAND: Record<string, string> = {
  anthropic: "claude auth login",
  openai: "codex login",
  gemini: "agy acp --login",
};

export function ApiKeysSection({ onOpenDshProviders }: { onOpenDshProviders: () => void }) {
  const [data, setData] = useState<Listing | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(() => {
    setLoadFailed(false);
    api<Listing>("credentials").then(setData).catch((err) => {
      setLoadFailed(true);
      toast((err as Error).message, "error");
    });
  }, []);
  useEffect(load, [load]);

  if (!data) {
    return <div className="rz-center">{loadFailed
      ? <Button size="small" variant="outlined" onClick={load}>重试</Button>
      : <LoaderCircle size={20} className="spin" />}</div>;
  }

  return (
    <div className="rz-settings-block">
      <div className="rz-settings-title">订阅</div>
      {data.subscriptions.map((subscription) => (
        <div key={subscription.provider} className="rz-settings-row">
          <div>
            <div className="rz-settings-title">
              {subscription.loggedIn ? <CircleCheck size={16} className="ok" /> : <CircleDashed size={16} />} {subscription.label}
            </div>
            <div className="dim">{subscription.loggedIn
              ? `已登录${subscription.plan ? ` · ${subscription.plan}` : ""}`
              : <>未登录：在服务器上运行 <span className="mono">{LOGIN_COMMAND[subscription.provider]}</span></>}</div>
          </div>
        </div>
      ))}

      <div className="rz-settings-title" style={{ marginTop: 10 }}><KeyRound size={17} /> API key</div>
      {data.providers.map((provider) => (
        <KeyRow
          key={provider.id}
          p={provider}
          onChanged={(providers) => setData((current) => current ? { ...current, providers } : current)}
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
