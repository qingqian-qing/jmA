import { useEffect, useState } from "react";
import { UserRound, X } from "lucide-react";

import { registerBackHandler } from "../platform/shell";
import { acfanLogin, acfanRegister } from "./client";

type AcfanLoginDialogProps = {
  open: boolean;
  onClose: () => void;
  onLoggedIn: (account: string) => void;
};

export default function AcfanLoginDialog(props: AcfanLoginDialogProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { open, onClose } = props;
  useEffect(() => {
    if (!open) {
      setPassword("");
      setConfirm("");
      setError("");
      setMode("login");
      return;
    }
    return registerBackHandler(() => {
      if (!busy) onClose();
      return true;
    });
  }, [open, busy, onClose]);

  if (!open) return null;

  const submit = async () => {
    if (busy || !account.trim() || !password || (mode === "register" && !confirm)) return;
    setError("");
    if (mode === "register" && password !== confirm) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      const name =
        mode === "register"
          ? await acfanRegister(account, password)
          : await acfanLogin(account, password);
      setPassword("");
      setConfirm("");
      props.onLoggedIn(name);
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : typeof e === "string" ? e : "操作失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-x-0 top-0 z-[120] flex items-end justify-center bg-black/50 pt-[var(--safe-area-top)] backdrop-blur-sm sm:items-center"
      style={{ bottom: "var(--jm-keyboard-height)" }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) props.onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === "register" ? "注册 AcFan 账号" : "登录 AcFan 账号"}
        className="max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface p-5 pb-[calc(1.25rem+var(--safe-area-bottom))] text-zinc-900 shadow-2xl sm:rounded-[28px]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-zinc-300 sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="grid h-11 w-11 flex-none place-items-center rounded-2xl bg-accent/10 text-accent">
            <UserRound size={22} />
          </div>
          <div>
            <h2 className="text-lg font-bold">
              {mode === "register" ? "注册 AcFan 账号" : "登录 AcFan 账号"}
            </h2>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              {mode === "register"
                ? "账号为 6–12 位英文字母或数字，密码 6–20 位。注册即创建 AcFan 平台账号。"
                : "使用 A站账号参与评论和点赞，与 JM 账号独立。"}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className="rounded-full bg-zinc-100 p-2.5 text-zinc-700"
            onClick={props.onClose}
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex rounded-pill bg-accent/5 p-1">
          {(["login", "register"] as const).map((item) => (
            <button
              key={item}
              type="button"
              disabled={busy}
              onClick={() => {
                setMode(item);
                setConfirm("");
                setError("");
              }}
              className={[
                "flex-1 rounded-pill px-3 py-2.5 text-sm font-medium transition-colors",
                mode === item ? "bg-accent text-accent-fg" : "text-zinc-600 hover:text-zinc-900",
              ].join(" ")}
            >
              {item === "login" ? "登录" : "注册"}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs text-zinc-500">账号（6–12 位字母或数字）</span>
            <input
              disabled={busy}
              autoComplete="username"
              value={account}
              onChange={(event) => setAccount(event.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 w-full rounded-2xl border border-transparent bg-accent/5 px-4 text-base outline-none focus:border-accent"
              placeholder="AcFan 账号"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-zinc-500">密码（6–20 位）</span>
            <input
              disabled={busy}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 w-full rounded-2xl border border-transparent bg-accent/5 px-4 text-base outline-none focus:border-accent"
              placeholder="登录密码"
              onKeyDown={(event) => {
                if (event.key === "Enter" && mode === "login") void submit();
              }}
            />
          </label>
          {mode === "register" ? (
            <label className="block">
              <span className="mb-1.5 block text-xs text-zinc-500">确认密码</span>
              <input
                disabled={busy}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                type="password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className="h-12 w-full rounded-2xl border border-transparent bg-accent/5 px-4 text-base outline-none focus:border-accent"
                placeholder="再输入一次密码"
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submit();
                }}
              />
            </label>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="break-words rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
            >
              {error}
            </div>
          ) : null}
          <button
            type="button"
            disabled={busy || !account.trim() || !password || (mode === "register" && !confirm)}
            onClick={() => void submit()}
            className="inline-flex h-12 w-full items-center justify-center rounded-pill bg-accent px-4 text-sm font-semibold text-accent-fg disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "处理中…" : mode === "register" ? "注册并登录" : "登录"}
          </button>
        </div>
      </div>
    </div>
  );
}
