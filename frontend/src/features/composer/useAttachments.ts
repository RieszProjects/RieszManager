/** Upload management for files attached to the composer. */
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/api/client";
import type { UploadMeta } from "@/api/types";
import { toast } from "@/store/ui";

export interface Attachment {
  localId: number;
  name: string;
  size: number;
  mime: string;
  status: "uploading" | "done" | "error";
  upload?: UploadMeta;
  previewUrl?: string;
}

const MAX_IMAGE_EDGE = 2000;
let nextId = 0;

/** Downscale very large images (keeps uploads small and within API limits). */
async function prepareImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1 && file.size < 3.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

export const AttachmentDropContext = createContext<RefObject<((files: File[]) => void) | null> | null>(null);

export function useAttachments(readOnly: boolean) {
  const receiver = useContext(AttachmentDropContext);
  const [items, setItems] = useState<Attachment[]>([]);
  const pending = useRef(new Map<number, AbortController>());
  const urls = useRef(new Map<number, string>());

  const release = useCallback((id: number) => {
    pending.current.get(id)?.abort();
    pending.current.delete(id);
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
  }, []);

  const releaseAll = useCallback(() => {
    pending.current.forEach((_, id) => release(id));
    urls.current.forEach((_, id) => release(id));
  }, [release]);

  useLayoutEffect(() => releaseAll, [releaseAll]);

  const add = useCallback(async (files: File[]) => {
    // Register the entire batch before decoding or uploading. Otherwise the
    // composer can send between files and omit the rest of the drop.
    const batch = files.map((original) => {
      const localId = ++nextId;
      const controller = new AbortController();
      pending.current.set(localId, controller);
      return { original, localId, signal: controller.signal };
    });
    const queued = batch.map(({ original, localId }): Attachment => ({
      localId, name: original.name || "粘贴的图片.png", size: original.size, mime: original.type, status: "uploading",
    }));
    setItems((cur) => [...cur, ...queued]);

    for (const { original, localId, signal } of batch) {
      if (signal.aborted) continue;
      const update = (patch: Partial<Attachment>) => {
        if (!signal.aborted) setItems((cur) => cur.map((a) => a.localId === localId ? { ...a, ...patch } : a));
      };
      try {
        const file = await prepareImage(original);
        if (signal.aborted) continue;
        // HEIC and similar files use the server's converted preview.
        const showable = file.type.startsWith("image/") && !/hei[cf]|avif|tiff|bmp/.test(file.type) && !/\.(hei[cf]|hif|avif|tiff?|bmp)$/i.test(file.name);
        if (showable) {
          const previewUrl = URL.createObjectURL(file);
          urls.current.set(localId, previewUrl);
          update({ previewUrl, name: file.name || "粘贴的图片.png", size: file.size, mime: file.type });
        }
        const form = new FormData();
        form.append("file", file, file.name || "pasted.png");
        const { upload } = await api<{ upload: UploadMeta }>("uploads", { body: form, signal });
        const converted = upload.mime.startsWith("image/") && upload.mime !== file.type;
        update({ status: "done", upload,
          ...(converted ? { name: upload.name, size: upload.size, mime: upload.mime, previewUrl: `/api/uploads/${upload.id}` } : {}),
        });
      } catch (err) {
        if (!signal.aborted) {
          toast(`上传失败：${(err as Error).message}`, "error");
          update({ status: "error" });
        }
      } finally {
        pending.current.delete(localId);
      }
    }
  }, []);

  useLayoutEffect(() => {
    if (!receiver || readOnly) return;
    receiver.current = add;
    return () => { receiver.current = null; };
  }, [receiver, readOnly, add]);

  const remove = useCallback((localId: number) => {
    release(localId);
    setItems((cur) => cur.filter((a) => a.localId !== localId));
  }, [release]);
  const clear = useCallback(() => {
    releaseAll();
    setItems([]);
  }, [releaseAll]);
  /** Only remove attachments that went out with this message. */
  const removeUploaded = useCallback((ids: string[]) => {
    for (const item of items) {
      if (item.upload && ids.includes(item.upload.id)) remove(item.localId);
    }
  }, [items, remove]);

  return {
    items,
    add,
    remove,
    clear,
    removeUploaded,
    uploading: items.some((a) => a.status === "uploading"),
    ids: items.filter((a) => a.status === "done" && a.upload).map((a) => a.upload!.id),
  };
}
