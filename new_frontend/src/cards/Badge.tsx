import { useState, type FormEvent } from "react";
import { Dice5, IdCard } from "lucide-react";
import { makeLook, options } from "../art/human";
import { Portrait } from "./Portrait";
import type { Identity } from "./service";

type BadgeProps = {
  initial: Identity;
  save: (value: Identity) => Promise<void>;
  cancel?: () => void;
};

export function Badge({ initial, save, cancel }: BadgeProps) {
  const [name, setName] = useState(initial.name);
  const [look, setLook] = useState(() =>
    options.map(({ values }, i) => (values[Number(initial.look[i])] ? initial.look[i] : "0")).join(""),
  );
  const [category, select] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) return setError("请输入姓名");
    if (Array.from(trimmed).length > 256) return setError("姓名最多可用 256 个字符");
    setBusy(true);
    setError("");
    try {
      await save({ name: trimmed, look });
    } catch (err) {
      setError(err instanceof Error ? err.message : "工牌保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="id-card" onSubmit={submit}>
      <h2 className="id-heading">
        <IdCard size={22} />
        {cancel ? "编辑工牌" : "我的工牌"}
      </h2>
      <fieldset disabled={busy}>
        <div className="id-summary">
          <div className="id-photo">
            <Portrait look={look} />
          </div>
          <div className="id-fields">
            <label>
              姓名
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
                }}
              />
            </label>
            <button type="button" className="icon" onClick={() => setLook(makeLook(String(Math.random())))}>
              <Dice5 size={17} />
              随机形象
            </button>
          </div>
        </div>
        <div className="id-categories" role="group" aria-label="形象">
          {options.map(({ name }, i) => (
            <button type="button" key={name} aria-pressed={i === category} onClick={() => select(i)}>
              {name}
            </button>
          ))}
        </div>
        <div className="id-choices" role="group" aria-label={options[category].name}>
          {options[category].values.map((value, i) => (
            <button
              type="button"
              key={value}
              aria-pressed={Number(look[category]) === i}
              onClick={() => setLook(look.slice(0, category) + i + look.slice(category + 1))}
            >
              {value}
            </button>
          ))}
        </div>
        {error && <div role="alert">{error}</div>}
        <div className="id-actions">
          {cancel && (
            <button type="button" onClick={cancel}>
              取消
            </button>
          )}
          <button type="submit" className="primary">
            {busy ? "保存中…" : "保存工牌"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
