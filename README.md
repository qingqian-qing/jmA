# <img src="jm/public/favicon.png" width="36" alt=""> jmA

[下载 Android ARM64 安装包](https://github.com/qingqian-qing/jmA/releases/latest) · [源代码](https://github.com/qingqian-qing/jmA) · [GPL-3.0](LICENSE)

jmA 是一个基于 Tauri、React 和 Android Media3 的第三方客户端。首页可以在 JM 与 A站之间切换，底部搜索固定用于 JM 漫画。Android 包名为 `jm.qian`。

界面与交互参考 VeneraX 和 animeko，按 jmA 的技术栈重新实现；项目代码、功能取舍和后续维护独立进行。

## 当前功能

- **JM**：登录、搜索、详情、阅读、收藏、历史、缓存、阅读进度与导出；首页栏目可编辑，阅读器支持连续与分页模式。
- **A站**：首页推荐与分类、视频详情、选集、评论、社区动态与关键词搜索、登录、收藏、历史、下载。
- **书架**：统一查看 JM 漫画收藏/历史/缓存，以及 A站本机收藏、历史、下载；已登录 A站时可只读查看云端喜欢和浏览记录。
- **播放器**：Android 原生 Media3 播放，支持 HLS、AES-128、倍速、选集、续播、锁屏、长按 2 倍速、亮度/音量/进度手势、画面比例和全屏横屏；网页播放器带 animeko 风格控制栏与手势。
- **设置**：主题与色彩（浅色/深色/自动、纯黑、动态主题、毛玻璃）、漫画阅读、视频播放、网络与代理、缓存备份、双站账号、更新与开源信息。
- **更新**：启动后检查 GitHub Releases，并显示可关闭的更新提示栏。

## 安装

Android ARM64 安装包发布在 [Releases](https://github.com/qingqian-qing/jmA/releases)。当前 CI 使用临时签名，若与旧版签名不一致，请先备份本地数据再卸载旧版。

## 开发

```bash
cd jm
pnpm install
pnpm exec tsc --noEmit
pnpm build
```

Android 构建由 GitHub Actions 的 `android-release` 工作流完成。

## 开源与归属

本项目以 **GPL-3.0** 发布，完整协议见 [LICENSE](LICENSE)。

代码基础来自 [alexsunxl/jm-tauri](https://github.com/alexsunxl/jm-tauri)（GPL-3.0）及其后续修改版 [qusuan85-dev/jm-tauri-darkmode](https://github.com/qusuan85-dev/jm-tauri-darkmode)。上游代码、版权和许可证归属保持不变；jmA 当前的界面、功能取舍、A站集成、原生播放器和书架实现是独立开发的成果。

界面与交互参考了以下项目，按 jmA 的技术栈重新实现，没有复制它们的源码：

- [Kyosee/VeneraX](https://github.com/Kyosee/VeneraX)（GPL-3.0）— 首页栏目与布局编辑、阅读器与阅读设置
- [open-ani/animeko](https://github.com/open-ani/animeko)（AGPL-3.0）— 播放器界面与手势、主题与色彩、网络代理设置

接口与协议研究参考：

- [hect0x7/JMComic-Crawler-Python](https://github.com/hect0x7/JMComic-Crawler-Python) — JM API 与图片解码
- [JUKOMU/JMComic-Api-Java](https://github.com/JUKOMU/JMComic-Api-Java) — JM 接口实现
- [tonquer/JMComic-qt](https://github.com/tonquer/JMComic-qt) — 图片拼接与移动端 API
- [youshen2/PicaV](https://github.com/youshen2/PicaV) — AcFan 接口协议研究
- [misaka10032w/Han1meViewer](https://github.com/misaka10032w/Han1meViewer) — 播放器交互研究（Apache-2.0）

> animeko 采用 AGPL-3.0，与 jmA 的 GPL-3.0 不兼容。如果以后要直接复用它的源码，jmA 必须改为 AGPL-3.0。

> jmA 不是禁漫或 AcFan 官方客户端。内容来自第三方站点，版权归原权利人。请遵守所在地区法律法规。
