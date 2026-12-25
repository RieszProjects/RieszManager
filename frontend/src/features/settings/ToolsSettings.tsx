/** Settings → Tools: global enable/disable management for Riesz Manager's agent tools. */
import { Button, Switch } from "@mui/material";
import { ChevronDown, ChevronRight, Globe, LoaderCircle, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api/client";
import { toast } from "@/store/ui";

interface ManagedTool {
  name: string;
  label: string;
  description: string;
  readOnly?: boolean;
  enabled: boolean;
}

interface ToolGroupView {
  id: string;
  label: string;
  description: string;
  kind: "builtin" | "mcp" | "native";
  available: boolean;
  unavailableReason?: string | null;
  enabled: boolean;
  partial: boolean;
  enabledCount: number;
  totalCount: number;
  tools: ManagedTool[];
}

interface ToolsListing {
  groups: ToolGroupView[];
  nativeGroup?: ToolGroupView;
  summary: {
    enabledBuiltin: number;
    totalBuiltin: number;
    browserAvailable: boolean;
    browserEnabled: boolean;
    hasDisabled: boolean;
  };
}

/** First sentence of an agent-facing tool description, kept short for the settings list. */
function shortDescription(text: string): string {
  const first = text.split(/[。！？]/)[0]?.trim() ?? text.trim();
  return first.length > 72 ? `${first.slice(0, 72)}…` : first;
}

export function ToolsSettings() {
  const [data, setData] = useState<ToolsListing | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ native: true });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setLoadFailed(false);
    api<ToolsListing>("tools/manage").then((res) => {
      if (alive.current) setData(res);
    }).catch((err) => {
      if (!alive.current) return;
      setLoadFailed(true);
      toast((err as Error).message, "error");
    });
  }, []);

  useEffect(load, [load]);

  const mutate = async (key: string, body: Record<string, unknown>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      const next = await api<ToolsListing>("tools/manage", { body });
      if (alive.current) setData(next);
    } catch (err) {
      if (alive.current) toast((err as Error).message, "error");
    } finally {
      if (alive.current) setBusyKey(null);
    }
  };

  if (!data) {
    return (
      <div className="rz-center">
        {loadFailed
          ? <Button size="small" variant="outlined" onClick={load}>重试</Button>
          : <LoaderCircle size={20} className="spin" />}
      </div>
    );
  }

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Native capability names share their IDs with the corresponding Riesz groups.
  const rieszLabels = new Map(data.groups.map((group) => [group.id, group.label]));

  const renderGroup = (group: ToolGroupView) => {
    const native = group.kind === "native";
    const expandable = group.kind !== "mcp";
    const isOpen = expandable && Boolean(expanded[group.id]);
    const switchChecked = group.enabled || group.partial;
    const countState = !group.available
      ? "off"
      : group.enabled
        ? "all"
        : group.partial
          ? "partial"
          : "off";
    return (
      <div key={group.id} className={`rz-tool-group${isOpen ? " open" : ""}${!group.available ? " unavailable" : ""}`}>
        <div className="rz-tool-group-row">
          {expandable ? (
            <button
              type="button"
              className="rz-tool-group-toggle"
              aria-expanded={isOpen}
              onClick={() => toggleExpand(group.id)}
            >
              <span className="rz-tool-caret" aria-hidden="true">
                {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </span>
              <div className="rz-tool-group-info">
                <div className={native ? "rz-settings-title" : "rz-tool-group-title"}>
                  <span>{group.label}</span>
                  <span className={`rz-tool-count mono ${countState}`}>
                    {group.enabledCount}/{group.totalCount}
                  </span>
                </div>
                <div className="dim">{native ? "开启时沿用各 Harness 的设置。" : group.description}</div>
              </div>
            </button>
          ) : (
            <div className="rz-tool-group-static">
              <span className="rz-tool-caret" aria-hidden="true">
                <Globe size={15} />
              </span>
              <div className="rz-tool-group-info">
                <div className="rz-tool-group-title">
                  <span>{group.label}</span>
                  <span className={`rz-tool-count mono ${countState}`}>
                    {!group.available ? "不可用" : group.enabled ? "已开启" : "已关闭"}
                  </span>
                </div>
                <div className="dim">
                  {group.available ? group.description : group.unavailableReason}
                </div>
              </div>
            </div>
          )}
          <Switch
            checked={switchChecked}
            disabled={!group.available || busyKey !== null}
            onChange={(_, checked) => void mutate(`g:${group.id}`,
              native ? { native: "all", enabled: checked } : { group: group.id, enabled: checked })}
            slotProps={{ input: { "aria-label": `${group.label}总开关` } }}
          />
        </div>

        {isOpen && (
          <div className="rz-tool-items">
            {group.tools.map((tool) => (
              <div key={tool.name} className={`rz-tool-item${tool.enabled ? "" : " off"}`}>
                <div className="rz-tool-item-info">
                  <div className="rz-tool-item-title">
                    <span>{tool.label}</span>
                    {!native && <span className="rz-tool-name mono">{tool.name}</span>}
                  </div>
                  <div className="dim">{native ? tool.description : shortDescription(tool.description)}</div>
                  {native && rieszLabels.has(tool.name) && (
                    <div className="dim rz-tool-overlap">对应 Riesz 的「{rieszLabels.get(tool.name)}」</div>
                  )}
                </div>
                <Switch
                  size="small"
                  checked={tool.enabled}
                  disabled={busyKey !== null}
                  onChange={(_, checked) => void mutate(`t:${tool.name}`,
                    native ? { native: tool.name, enabled: checked } : { tool: tool.name, enabled: checked })}
                  slotProps={{ input: { "aria-label": tool.label } }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rz-tools-section">
      <div className="rz-tools-head">
        <div className="dim">
          Riesz 工具关闭后立即停用，内置工具在下次启动时更新。
        </div>
        {data.summary.hasDisabled && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<RotateCcw size={13} />}
            disabled={busyKey !== null}
            onClick={() => void mutate("reset", { reset: true })}
          >
            全部开启
          </Button>
        )}
      </div>

      {data.nativeGroup && (
        <section aria-label={data.nativeGroup.label} className="rz-tools-list">
          {renderGroup(data.nativeGroup)}
        </section>
      )}
      <section aria-labelledby="riesz-tools-heading">
        <h3 id="riesz-tools-heading" className="rz-settings-title rz-tool-source">Riesz Manager 提供的工具</h3>
        <div className="rz-tools-list">{data.groups.map(renderGroup)}</div>
      </section>
    </div>
  );
}
