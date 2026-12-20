import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Activity, Loader2 } from "lucide-react";

function validProxy(value: string) {
  if (!value) return true;
  const match = /^(?:http|socks5h?):\/\/(?:\[[\da-f:]+\]|[^\s:@/?#\\]+):(\d+)$/i.exec(value);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

export default function ProxySettings({ onSaved }: { onSaved: (address: string) => void }) {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | "test" | null>("read");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const address = value.trim();
  const valid = validProxy(address);

  useEffect(() => {
    let active = true;
    invoke<{ socksProxy?: string | null }>("api_config_get").then((cfg) => {
      if (!active) return;
      const proxy = cfg?.socksProxy ?? "";
      setValue(proxy);
      setSaved(proxy);
      onSaved(proxy);
    }).catch(() => {
      if (active) setResult({ ok: false, text: "读取代理失败，请重新打开设置。" });
    }).finally(() => { if (active) setBusy(null); });
    return () => { active = false; };
  }, [onSaved]);

  async function submit(action: "test" | "save") {
    if (busy || !valid) return;
    setBusy(action);
    setResult(null);
    try {
      const args = { proxy: address || null };
      if (action === "test") {
        const text = await invoke<string>("acfan_proxy_test", args);
        setResult({ ok: true, text: `${address ? "代理" : "直连"}测试：${text}` });
      } else {
        await invoke("api_config_set_socks_proxy", args);
        setSaved(address);
        onSaved(address);
        setResult({ ok: true, text: address ? "已保存，下次请求生效。" : "已关闭应用代理。" });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setResult({ ok: false, text: `${action === "test" ? "测试" : "保存"}失败：${message}` });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 rounded-3xl bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">应用代理</h2>
        <span className="text-xs text-accent">{saved === null ? (busy === "read" ? "读取中…" : "状态未知") : saved ? "已启用" : "未启用"}</span>
      </div>
      <p className="text-xs leading-5 text-zinc-600">用于 JM 和 A站的接口、图片、下载及原生视频播放。网页备用播放不使用此设置，也不会更改手机的系统代理。</p>
      <label className="block">
        <span className="text-sm font-medium">代理地址</span>
        {saved !== null && address !== saved && <span className="ml-2 text-xs text-accent">未保存</span>}
        <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          value={value} disabled={!!busy} aria-invalid={!valid} aria-describedby="proxy-help"
          onChange={(e) => { setValue(e.currentTarget.value); setResult(null); }}
          placeholder="socks5://127.0.0.1:1080"
          className="mt-2 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm outline-none focus:border-accent" />
      </label>
      <p id="proxy-help" className={`text-xs leading-5 ${valid ? "text-zinc-600" : "text-red-600"}`}>
        填写协议、主机和端口，支持 HTTP、SOCKS5、SOCKS5H，不支持账号密码。留空测试直连；清空后保存即可关闭代理。
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="inline-flex h-11 items-center gap-1.5 rounded-full bg-accent/10 px-4 text-sm font-medium text-accent disabled:opacity-50"
          disabled={!!busy || !valid} onClick={() => void submit("test")}>
          {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
          {busy === "test" ? "测试中…" : "测试 A站"}
        </button>
        <button type="button" disabled={!!busy || !value} onClick={() => { setValue(""); setResult(null); }}
          className="h-11 rounded-full px-3 text-sm text-zinc-700 disabled:opacity-50">清空</button>
        <button type="button" disabled={!!busy || !valid || address === saved} onClick={() => void submit("save")}
          className="ml-auto h-11 rounded-full bg-accent px-5 text-sm font-medium text-accent-fg disabled:opacity-50">{busy === "save" ? "保存中…" : "保存"}</button>
      </div>
      {result && <p role="status" className={`break-words text-sm ${result.ok ? "text-accent" : "text-red-600"}`}>{result.text}</p>}
    </section>
  );
}
