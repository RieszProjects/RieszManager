/** Files are normally protected until drop. Some drag sources only advertise items. */
export function isFileDrag(data: DataTransfer): boolean {
  return Array.from(data.types).includes("Files") || data.files.length > 0
    || Array.from(data.items ?? []).some((item) => item.kind === "file");
}

/** Copy during the event. Do not add the same files twice when both APIs expose them. */
export function droppedFiles(data: DataTransfer): File[] {
  if (data.files.length) return Array.from(data.files);
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return files;
}
