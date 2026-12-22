/**
 * Proxy preferences of the app.
 *
 * Three modes, mirroring the reference player: the proxy is off, the proxy is
 * taken from the system, or a custom address is used. The address may carry
 * credentials (`scheme://user:pass@host:port`).
 *
 * The preferences live in localStorage; the address that is actually applied
 * to the app is stored by the backend (`api_config_set_socks_proxy`), so the
 * two are kept in sync when the user saves.
 */

export type ProxyMode = "off" | "system" | "custom";

export type ProxyPrefs = {
  mode: ProxyMode;
  /** Custom proxy address, e.g. `socks5://user:pass@127.0.0.1:1080`. */
  address: string;
};

export const PROXY_PREFS_KEY = "jm_proxy_prefs";

export const DEFAULT_PROXY_PREFS: ProxyPrefs = { mode: "off", address: "" };

const SUPPORTED_SCHEMES = ["http", "socks5", "socks5h"] as const;

export const PROXY_MODE_LABELS: Record<ProxyMode, string> = {
  off: "关闭",
  system: "系统代理",
  custom: "自定义",
};

export const PROXY_ADDRESS_EXAMPLE = "socks5://user:pass@127.0.0.1:1080";

export function isProxyMode(value: unknown): value is ProxyMode {
  return value === "off" || value === "system" || value === "custom";
}

export function getProxyPrefs(): ProxyPrefs {
  try {
    const raw = localStorage.getItem(PROXY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PROXY_PREFS };
    const saved = JSON.parse(raw) as Partial<ProxyPrefs>;
    return {
      mode: isProxyMode(saved.mode) ? saved.mode : DEFAULT_PROXY_PREFS.mode,
      address: typeof saved.address === "string" ? saved.address : "",
    };
  } catch {
    return { ...DEFAULT_PROXY_PREFS };
  }
}

export function saveProxyPrefs(partial: Partial<ProxyPrefs>): ProxyPrefs {
  const current = getProxyPrefs();
  const next: ProxyPrefs = {
    mode: isProxyMode(partial.mode) ? partial.mode : current.mode,
    address: typeof partial.address === "string" ? partial.address : current.address,
  };
  try {
    localStorage.setItem(PROXY_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Storage is unavailable; the settings still work for this session.
  }
  return next;
}

export type ProxyValidation = { ok: boolean; message?: string };

const ADDRESS_PATTERN =
  /^(http|socks5|socks5h):\/\/(([^:@\s/]+)(:([^@\s/]*))?@)?(\[[0-9a-fA-F:.]+\]|[^\s:@/]+):(\d{1,5})$/i;

/**
 * Validates a custom proxy address.
 *
 * Accepts `http`, `socks5` and `socks5h`, an optional `user:pass` pair and a
 * mandatory port.
 */
export function validateProxyAddress(value: string): ProxyValidation {
  const address = value.trim();
  if (!address) return { ok: false, message: "请填写代理地址" };
  const match = ADDRESS_PATTERN.exec(address);
  if (!match) {
    return {
      ok: false,
      message: "格式不正确，应为 http / socks5 / socks5h://[用户:密码@]主机:端口",
    };
  }
  const scheme = match[1].toLowerCase();
  if (!SUPPORTED_SCHEMES.includes(scheme as (typeof SUPPORTED_SCHEMES)[number])) {
    return { ok: false, message: `不支持的协议 ${scheme}，仅支持 ${SUPPORTED_SCHEMES.join(" / ")}` };
  }
  const port = Number(match[7]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, message: "端口需要在 1 - 65535 之间" };
  }
  try {
    const url = new URL(address);
    if (!url.hostname) return { ok: false, message: "主机名无效" };
  } catch {
    return { ok: false, message: "地址无法解析" };
  }
  return { ok: true };
}

/** The address the app should use: only the custom mode carries one. */
export function effectiveProxyAddress(prefs: ProxyPrefs): string {
  return prefs.mode === "custom" ? prefs.address.trim() : "";
}

/** A short description of what is currently in effect. */
export function describeProxy(prefs: ProxyPrefs, appliedAddress: string): string {
  if (prefs.mode === "custom") return prefs.address.trim() || "未填写地址";
  if (prefs.mode === "system") return "跟随系统代理设置";
  return appliedAddress ? `已关闭（后端仍有 ${appliedAddress}）` : "已关闭";
}
