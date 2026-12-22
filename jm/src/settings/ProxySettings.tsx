import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Check, Loader2, RefreshCw, X } from "lucide-react";

import {
  PROXY_ADDRESS_EXAMPLE,
  PROXY_MODE_LABELS,
  PROXY_PREFS_KEY,
  describeProxy,
  effectiveProxyAddress,
  getProxyPrefs,
  saveProxyPrefs,
  validateProxyAddress,
  type ProxyMode,
} from "./proxyPrefs";

type TestState = "idle" | "running" | "ok" | "fail";
type TestResult = { state: TestState; text: string };
type ApiBaseLatency = { base: string; ms: number; ok: boolean; status?: number | null };

const MODES: ProxyMode[] = ["off", "system", "custom"];
const IDLE: TestResult = { state: "idle", text: "尚未测试" };
const RUNNING: TestResult = { state: "running", text: "检测中…" };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** JM 接口: through the given proxy, or measured on every known domain when direct. */
async function testJm(proxy: string | null): Promise<TestResult> {
  try {
    if (proxy) {
      return { state: "ok", text: await invoke<string>("api_proxy_check", { proxy }) };
    }
    const list = await invoke<ApiBaseLatency[]>("api_api_base_latency");
    if (!list.length) return { state: "fail", text: "没有可用的 JM 域名" };
    const reachable = list.filter((item) => item.ok);
    if (!reachable.length) return { state: "fail", text: `${list.length} 个 JM 域名均不可达` };
    const fastest = Math.min(...reachable.map((item) => item.ms));
    return { state: "ok", text: `${reachable.length}/${list.length} 个域名可达 · 最快 ${fastest} ms` };
  } catch (error) {
    return { state: "fail", text: errorText(error) };
  }
}

async function testAcfan(proxy: string | null): Promise<TestResult> {
  try {
    return { state: "ok", text: await invoke<string>("acfan_proxy_test", { proxy }) };
  } catch (error) {
    return { state: "fail", text: errorText(error) };
  }
}

function StatusIcon({ state }: { state: TestState }) {
  if (state === "running") return <Loader2 className="size-4 animate-spin text-zinc-500" aria-hidden />;
  if (state === "ok") return <Check className="size-4 text-accent" aria-hidden />;
  if (state === "fail") return <X className="size-4 text-red-600 dark:text-red-400" aria-hidden />;
  return <span className="size-4 rounded-full border border-zinc-300 dark:border-zinc-600" aria-hidden />;
}

function TestRow({ testId, name, hint, result }: { testId: string; name: string; hint: string; result: TestResult }) {
  const label = { idle: "未测试", running: "检测中", ok: "成功", fail: "失败" }[result.state];
  return (
    <li className="flex items-start gap-3 px-1 py-2">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
        <StatusIcon state={result.state} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-zinc-600">{hint}</span>
        <span className="mt-0.5 block break-words text-xs text-zinc-600" data-testid={`proxy-test-${testId}`}>
          {result.text}
        </span>
      </span>
      <span
        className={`shrink-0 text-xs ${
          result.state === "fail" ? "text-red-600 dark:text-red-400" : result.state === "ok" ? "text-accent" : "text-zinc-500"
        }`}
      >
        {label}
      </span>
    </li>
  );
}

export default function ProxySettings({ onSaved }: { onSaved: (address: string) => void }) {
  const initial = getProxyPrefs();
  const [mode, setMode] = useState<ProxyMode>(initial.mode);
  const [address, setAddress] = useState(initial.address);
  const [saved, setSaved] = useState(initial);
  const [applied, setApplied] = useState("");
  const [busy, setBusy] = useState<"read" | "save" | null>("read");
  const [tests, setTests] = useState<{ jm: TestResult; acfan: TestResult }>({ jm: IDLE, acfan: IDLE });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const runId = useRef(0);

  const testing = tests.jm.state === "running" || tests.acfan.state === "running";
  const validation = mode === "custom" ? validateProxyAddress(address) : { ok: true };
  const dirty = mode !== saved.mode || (mode === "custom" && address.trim() !== saved.address);

  const runTests = useCallback(async (proxy: string | null) => {
    const ticket = ++runId.current;
    setTests({ jm: RUNNING, acfan: RUNNING });
    const [jm, acfan] = await Promise.all([testJm(proxy), testAcfan(proxy)]);
    if (ticket === runId.current) setTests({ jm, acfan });
  }, []);

  useEffect(() => {
    let active = true;
    if (!isTauri()) {
      setBusy(null);
      setMessage({ ok: false, text: "当前环境不支持代理设置。" });
      return;
    }
    void (async () => {
      try {
        const cfg = await invoke<{ socksProxy?: string | null; proxyDisabled?: boolean }>("api_config_get");
        if (!active) return;
        const backend = cfg?.socksProxy ?? "";
        setApplied(backend);
        // A proxy stored by an older version (or by the login page) becomes the custom address.
        if (!localStorage.getItem(PROXY_PREFS_KEY) && (backend || cfg?.proxyDisabled)) {
          const next = saveProxyPrefs(backend ? { mode: "custom", address: backend } : { mode: "off", address: "" });
          setMode(next.mode);
          setAddress(next.address);
          setSaved(next);
        }
        onSaved(backend);
        setBusy(null);
        await runTests(backend || null);
      } catch (error) {
        if (!active) return;
        setBusy(null);
        setMessage({ ok: false, text: `读取代理失败：${errorText(error)}` });
      }
    })();
    return () => {
      active = false;
      runId.current++;
    };
  }, [onSaved, runTests]);

  async function save() {
    if (busy || testing || !validation.ok) return;
    setBusy("save");
    setMessage(null);
    const next = { mode, address: address.trim() };
    const proxy = effectiveProxyAddress(next) || null;
    try {
      await invoke("api_config_set_socks_proxy", { proxy, disabled: mode === "off" });
      saveProxyPrefs(next);
      setSaved(next);
      setApplied(proxy ?? "");
      onSaved(proxy ?? "");
      setMessage({ ok: true, text: next.mode === "off" ? "已保存，代理已关闭。" : next.mode === "system" ? "已保存，使用系统代理规则，正在测试连接…" : "已保存，正在测试连接…" });
      setBusy(null);
      await runTests(proxy);
    } catch (error) {
      setBusy(null);
      setMessage({ ok: false, text: `保存失败：${errorText(error)}` });
    }
  }

  return (
    <section className="space-y-3 rounded-3xl bg-surface p-4" aria-label="应用代理">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">应用代理</h2>
        <span className="text-xs text-accent" data-testid="proxy-effective">
          {busy === "read" ? "读取中…" : `当前生效：${describeProxy(saved, applied)}`}
        </span>
      </div>
      <p className="text-xs leading-5 text-zinc-600">
        用于 JM 和 A站的接口、图片、下载及原生视频播放。网页备用播放不使用此设置，也不会更改手机的系统代理。
      </p>

      <div role="radiogroup" aria-label="代理模式" className="grid grid-cols-3 gap-1 rounded-full bg-zinc-100 p-1 dark:bg-zinc-800">
        {MODES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            disabled={!!busy}
            onClick={() => {
              setMode(value);
              setMessage(null);
            }}
            className={`h-10 rounded-full text-sm font-medium transition-colors disabled:opacity-50 ${
              mode === value ? "bg-accent text-accent-fg" : "text-zinc-700 dark:text-zinc-200"
            }`}
          >
            {PROXY_MODE_LABELS[value]}
          </button>
        ))}
      </div>

      {mode === "custom" && (
        <label className="block">
          <span className="text-sm font-medium">
            代理地址
            {dirty && <span className="ml-2 text-xs text-accent">未保存</span>}
          </span>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            value={address}
            disabled={!!busy}
            aria-invalid={!validation.ok}
            aria-describedby="proxy-help"
            onChange={(event) => {
              setAddress(event.currentTarget.value);
              setMessage(null);
            }}
            placeholder={PROXY_ADDRESS_EXAMPLE}
            className="mt-2 h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm outline-none focus:border-accent dark:border-zinc-700 dark:bg-zinc-900"
          />
          <span
            id="proxy-help"
            role={validation.ok ? undefined : "alert"}
            className={`mt-1 block text-xs leading-5 ${validation.ok ? "text-zinc-600" : "text-red-600 dark:text-red-400"}`}
          >
            {validation.ok
              ? "支持 http、socks5、socks5h，可带 用户:密码@，端口必填。"
              : validation.message}
          </span>
        </label>
      )}

      {mode === "system" && (
        <p className="text-xs leading-5 text-zinc-600">
          应用请求交由系统默认的代理规则处理；Android 上通常等于直连。应用不会读取或修改手机的系统代理设置。
        </p>
      )}

      {mode === "off" && <p className="text-xs leading-5 text-zinc-600">应用请求不使用代理。</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!!busy || testing || !validation.ok || !dirty}
          onClick={() => void save()}
          className="h-11 rounded-full bg-accent px-5 text-sm font-medium text-accent-fg disabled:opacity-50"
        >
          {busy === "save" ? "保存中…" : "保存并测试"}
        </button>
        <button
          type="button"
          disabled={!!busy || testing}
          onClick={() => void runTests(applied || null)}
          className="inline-flex h-11 items-center gap-1.5 rounded-full bg-accent/10 px-4 text-sm font-medium text-accent disabled:opacity-50"
        >
          <RefreshCw className={`size-4 ${testing ? "animate-spin" : ""}`} />
          重新测试
        </button>
      </div>

      {message && (
        <p role="status" className={`break-words text-sm ${message.ok ? "text-accent" : "text-red-600 dark:text-red-400"}`}>
          {message.text}
        </p>
      )}

      <ul aria-label="连接测试结果" className="divide-y divide-zinc-200/60 rounded-2xl bg-zinc-50 px-3 dark:divide-zinc-700/60 dark:bg-zinc-900/60">
        <TestRow testId="jm" name="JM 接口" hint="漫画接口" result={tests.jm} />
        <TestRow testId="acfan" name="AcFan 入口" hint="视频接口" result={tests.acfan} />
      </ul>
    </section>
  );
}
