# AI Image Studio

<img src="mobile/android/app/src/main/res/mipmap-xxhdpi/studio_launcher.png" width="80" height="80" alt="雾青启动图标">

**雾青生图工作台**是一款独立的 Android 图像生成客户端。写好描述、选好参考图和通道，每一笔都由你确认；生成时可以返回首页继续写下一张。界面沿用雾青配色、轻磨砂和柔光。

[下载 Android ARM64 公开预览版](https://github.com/david-zdw/AI-Image-Studio/releases/tag/v0.14.0-public-preview) · [从源码构建](docs/BUILD.md) · [来源与第三方声明](docs/CREDITS.md)

## 上手

1. 安装 Releases 中的 **ARM64 APK**。要求 Android 7.0（API 24）或更高版本；面向兼容 APK 的 HarmonyOS 4.2，不适用于 HarmonyOS NEXT。
2. 打开 **设置 → 通道连接**，选择服务商，填写受信任的地址及自己的 API Key。应用不提供 Key、订阅或免费生成额度。优先使用 HTTPS；明文 HTTP 仅用于你明确确认的可信自建服务。
3. 在首页写提示词，按需添加参考图、调整画幅或镜头，点「生成图片」并确认。到「结果」点图看原图，长按可复制提示词、分享，或多选后删除。

## 功能与边界

- **独立运行。** React Native + Android 原生实现；手机不依赖电脑、DSH、Metro 或 Google Play 服务。在线生成仍需要有效的通道和网络。支持 Agnes、OpenAI、Grok、MiniMax、Seedream、Gemini 及 OpenAI 兼容接口；参数和可用模型取决于对应服务。
- **作品留在本机。** 草稿、作品记录和用户导入的资源位于应用私有存储；按通道和服务地址隔离凭据，由 Android Keystore 保护。只有主动提交才把本单提示词和参考图发送给所选服务。打开可选外部灵感来源会单独联网。
- **后台不重新下单。** 原生任务能通过已保存的回执查原单、取回原图或完成本地入册。不保证系统杀掉进程后还能收到无回执的同步结果；这种情形显示「待核实」，不会自动再次生成。
- **公开版词库。** 随包提供本项目编写的离线示例。未附第三方整套提示词、原图包、用户作品或设计参考截图；可通过系统选择器自行导入有使用权的 JSON 或 ZIP。

### 镜头预览

同一组窗边静物随焦距和光圈变化，帮助选择构图；这是离线示意，不是向服务商生成的作品。

| 18 mm · 广角 | 50 mm · 标准 | 100 mm · 特写 |
| :---: | :---: | :---: |
| ![18 mm 窗边静物](mobile/src/assets/lens-preview/window_18_deep.jpg) | ![50 mm 窗边静物](mobile/src/assets/lens-preview/window_50_middle.jpg) | ![100 mm 窗边静物](mobile/src/assets/lens-preview/window_100_open.jpg) |

**与原试用版并排安装。** 公开版包名为 `studio.imagelab.mobile.publicpreview`，不是旧试用版的覆盖更新；不会迁移或删除旧版作品、草稿和 Key。下载 APK 前，可核对发布页提供的 SHA-256。

[桌面插件](https://github.com/david-zdw/dsh-image-studio)是独立项目。本项目不是 DeepSeek、任何生图服务商或 DSH Go 的官方客户端。
