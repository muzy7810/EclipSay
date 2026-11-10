"use client";

import { useId, type ComponentProps, type Ref } from "react";
import { Check, FileText, LoaderCircle, Upload } from "lucide-react";
import styles from "./file-upload.module.css";

type FileUploadProps = Omit<ComponentProps<"input">, "type" | "className" | "title"> & {
  title: string;
  hint: string;
  fileName?: string;
  pending?: boolean;
  pendingLabel?: string;
  selectedLabel?: string;
  successLabel?: string;
  error?: boolean;
  errorLabel?: string;
  success?: boolean;
  inputRef?: Ref<HTMLInputElement>;
};

/** A real native input covers the label, so mouse and keyboard share one path. */
export function FileUpload({ title, hint, fileName, pending, pendingLabel = "正在处理文件…", selectedLabel = "文件已选择", successLabel = "已读取，可重新选择文件更换", error, errorLabel = "文件未处理成功，请检查下方提示后重试", success, inputRef, disabled, ...props }: FileUploadProps) {
  const id = useId();
  const Icon = pending ? LoaderCircle : success ? Check : fileName ? FileText : Upload;
  return <div className={styles.field} aria-busy={pending || undefined}>
    <label className={styles.target} data-disabled={disabled || undefined} data-state={error ? "error" : pending ? "pending" : success ? "success" : fileName ? "selected" : "idle"}>
      <input {...props} ref={inputRef} type="file" disabled={disabled} aria-describedby={[`${id}-hint`, props["aria-describedby"]].filter(Boolean).join(" ")} aria-invalid={error || props["aria-invalid"] || undefined} className={styles.input} />
      <span className={styles.icon} aria-hidden="true"><Icon className={pending ? "size-5 animate-spin" : "size-5"} /></span>
      <span className={styles.copy}>
        <span className={styles.title}>{title}</span>
        {fileName ? <span className={styles.name}>{fileName}</span> : null}
        <span className={styles.status} aria-live="polite">{pending ? pendingLabel : error ? errorLabel : success ? successLabel : fileName ? selectedLabel : disabled ? "暂时无法选择文件，请查看下方提示" : "点击选择文件，也可用键盘操作"}</span>
      </span>
      <span className={styles.action} aria-hidden="true">{fileName || success ? "重新选择" : "选择文件"}</span>
    </label>
    <p id={`${id}-hint`} className={styles.hint}>{hint}</p>
  </div>;
}
