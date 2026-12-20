import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ArrowUpCircle, X } from 'lucide-react';

let checked = 0;
let pending: Promise<string> | undefined;
function check() {
  if (!pending || Date.now() - checked > 6 * 3600000) {
    checked = Date.now();
    pending = invoke<{hasUpdate:boolean; latestTag:string}>('app_update_check')
      .then(r => r.hasUpdate ? r.latestTag : '').catch(() => '');
  }
  return pending;
}

export default function UpdateBanner() {
  const [tag, setTag] = useState('');
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const timer = window.setTimeout(() => void check().then(version => {
      if (active && version && localStorage.getItem('jm_skip_release') !== version) setTag(version);
    }), 4500);
    return () => { active = false; clearTimeout(timer); };
  }, []);
  if (!tag) return null;
  return <aside className="fixed inset-x-4 z-40 mx-auto flex max-w-md items-center rounded-2xl bg-surface px-3 text-sm text-accent shadow-lg" style={{bottom:'calc(5.5rem + var(--safe-area-bottom))'}}>
    <button className="flex h-12 flex-1 items-center gap-2" onClick={() => void openUrl('https://github.com/qingqian-qing/jmA/releases/latest')}><ArrowUpCircle size={20}/>jmA {tag} 可更新 · 查看新版</button>
    <button className="grid size-11 place-items-center" aria-label="忽略这个版本" onClick={() => { setTag(''); localStorage.setItem('jm_skip_release', tag); }}><X size={18}/></button>
  </aside>;
}
