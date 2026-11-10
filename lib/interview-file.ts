/** Client usability only; server validates file bytes and extraction limits. */
export function interviewFileError(file: Pick<File, "name" | "size">): string | null {
  if (!/\.(pdf|docx)$/i.test(file.name)) return "仅支持 PDF 或 DOCX 文件，请重新选择。";
  if (file.size === 0) return "文件为空，请重新选择。";
  if (file.size > 5 * 1024 * 1024) return "文件超过5MB，请删减或粘贴文本。";
  return null;
}
