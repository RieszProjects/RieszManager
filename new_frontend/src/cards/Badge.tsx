import { useState, type FormEvent } from "react";
import { Dice5, IdCard } from "lucide-react";
import { makeLook, options } from "../art/human";
import { appearance } from "../art/humanLook";
import { BrassClip, Pencil, WindowPane } from "./EmployeeArt";
import { Portrait } from "./Portrait";
import type { Identity } from "./service";

type BadgeProps = {
  initial: Identity;
  save: (value: Identity) => Promise<void>;
  cancel?: () => void;
  colleague?: boolean;
};

const nameLimit = 256;

// A title can exceed the profile limit. Only shorten the editable suggestion, never a typed nickname.
function suggestedName(title: string) {
  const chars = Array.from(title.trim());
  if (chars.length <= nameLimit) return title;
  return (
    chars
      .slice(0, nameLimit - 1)
      .join("")
      .trimEnd() + "…"
  );
}

// Sample the exact palette used by the portrait, including the current outfit.
const colorKeys = new Map([
  [0, "s"],
  [2, "h"],
  [6, "c"],
]);
function swatch(category: number, look: string) {
  const key = colorKeys.get(category);
  return key && <i aria-hidden="true" style={{ backgroundColor: appearance(look).colors[key] }} />;
}

export function Badge({ initial, save, cancel, colleague }: BadgeProps) {
  const editing = Boolean(cancel || colleague);
  const label = colleague ? "工牌昵称" : "姓名";
  const [initialName] = useState(() => (colleague ? suggestedName(initial.name) : initial.name));
  const [name, setName] = useState(initialName);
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
    if (!trimmed) return setError("请输入" + label);
    if (Array.from(trimmed).length > nameLimit) return setError(label + "最多可用 " + nameLimit + " 个字符");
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
    <form className={editing ? "id-card id-editor" : "id-card"} onSubmit={submit}>
      {editing && <BrassClip />}
      <h2 className="id-heading">
        {editing ? <Pencil /> : <IdCard size={22} />}
        {colleague ? "编辑工牌" : "我的工牌"}
      </h2>
      <fieldset disabled={busy}>
        <div className="id-summary">
          <div className={editing ? "id-window" : "id-photo"}>
            {editing && <WindowPane />}
            <Portrait look={look} />
          </div>
          <div className="id-fields">
            <label>
              {label}
              {colleague && (
                <small>
                  {name === initialName && initialName !== initial.name ? "标题过长，已缩短昵称" : "不更改会话标题"}
                </small>
              )}
              <input
                aria-label={label}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault();
                }}
              />
            </label>
            <button
              type="button"
              className={editing ? undefined : "icon"}
              onClick={() => setLook(makeLook(String(Math.random())))}
            >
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
          {options[category].values.map((value, i) => {
            const variant = look.slice(0, category) + i + look.slice(category + 1);
            return (
              <button
                type="button"
                key={value}
                aria-pressed={Number(look[category]) === i}
                onClick={() => setLook(variant)}
              >
                {editing && swatch(category, variant)}
                {value}
              </button>
            );
          })}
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
