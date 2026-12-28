import type { Person } from "./feed";
export interface Avatar {
  name: string;
  hair: number;
  skin: number;
  dye: number;
  outfit: number;
  accessory: number;
}
export interface Profile {
  player: Avatar | null;
  staff: Record<string, Avatar>;
}
export const skin = ["#ffe3bc", "#f8c998", "#dea575", "#b87b55", "#915641", "#714137"];
export const dye = ["#48323b", "#894932", "#d38149", "#f5be65", "#4e6682", "#378678", "#974e69", "#e2dad2"];
export const outfit = ["#287463", "#c45a39", "#36628e", "#865381", "#ca8a2e", "#804e3d", "#578732", "#ce7182"];
export const cuts = ["短发", "波波头", "马尾", "卷发", "长发", "丸子头", "报童帽", "贝雷帽"];
export const accents = ["无", "珍珠发夹", "山茶花", "蓝丝带", "金羽饰"];
export function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function identity(id: string): Avatar {
  let h = hash(id);
  const pick = (n: number) => (h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0) % n;
  const name =
    "林闻夏宋许陈叶季谢陆苏程江白沈凌温云顾石贺周秦钟安徐齐姚梁田鹿陶"[pick(32)] +
    "小之千书知星子雪亦若念予月一青以"[pick(16)] +
    "禾宁棠屿野川秋帆语竹晴岚乔悠南安"[pick(16)];
  return {
    name,
    hair: pick(cuts.length),
    skin: pick(skin.length),
    dye: pick(dye.length),
    outfit: pick(outfit.length),
    accessory: pick(accents.length),
  };
}

export type Pose = "idle" | "rest" | "walk" | "type" | "coffee" | "talk" | "papers" | "wait";
export type Face = "left" | "right" | "front" | "back";

export function employee(p: Person, profile: Profile) {
  const custom = profile.staff[p.id];
  const a = custom ?? identity(p.id);
  const name =
    custom?.name?.trim() || (!p.intern && p.title !== "未命名会话" && p.title.trim()) || identity(p.id).name;
  return { ...a, name };
}
export function nameTag(name: string) {
  let result = "",
    units = 0;
  for (const ch of name.replace(/\s+/g, " ")) {
    units += ch.charCodeAt(0) > 255 ? 2 : 1;
    if (units > 12) return result + "…";
    result += ch;
  }
  return result;
}
