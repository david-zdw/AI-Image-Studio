# AI Image Studio

<img src="mobile/android/app/src/main/res/mipmap-xxhdpi/studio_launcher.png" width="80" height="80" alt="雾青启动图标">

**雾青生图工作台**是一款独立的 Android 图像生成客户端。写好描述、选好参考图和通道，每一笔都由你确认；生成时可以返回首页继续写下一张。界面沿用雾青配色、轻磨砂和柔光。

[下载 Android ARM64 公开预览版](https://github.com/david-zdw/AI-Image-Studio/releases/tag/v0.18.0-public-preview) · [从源码构建](docs/BUILD.md) · [来源与第三方声明](docs/CREDITS.md)

## 上手

1. 安装 Releases 中的 **ARM64 APK**。要求 Android 7.0（API 24）或更高版本；面向兼容 APK 的 HarmonyOS 4.2，不适用于 HarmonyOS NEXT。
2. 打开 **设置 → 通道连接**，选择服务商，填写受信任的地址及自己的 API Key。应用不提供 Key、订阅或免费生成额度。优先使用 HTTPS；明文 HTTP 仅用于你明确确认的可信自建服务。
3. 在首页写提示词，按需添加参考图、调整画幅或镜头，点「生成图片」并确认。到「结果」点图看原图，长按可复制提示词、分享，或多选后删除。

## 功能与边界

- **独立运行。** React Native + Android 原生实现；手机不依赖电脑、DSH、Metro 或 Google Play 服务。在线生成仍需要有效的通道和网络。支持 Agnes、OpenAI、Grok、MiniMax、Seedream、Gemini 及 OpenAI 兼容接口；参数和可用模型取决于对应服务。
- **作品留在本机。** 草稿、作品记录和用户导入的资源位于应用私有存储；按通道和服务地址隔离凭据，由 Android Keystore 保护。只有主动提交才把本单提示词和参考图发送给所选服务。打开可选外部灵感来源会单独联网。
- **长单不用守着结果页。** 上游直接回图时，原生服务用同一次连接最多等待 15 分钟；上游返回可信查询地址时，应用按回执和服务端建议间隔查原单，图一就绪便下载到本机。系统强行停止或网关断开后，如果既没有回执也没有原图地址，任务会标为「待核实」，**不会自动重下付费单**。
- **常用提示词可以复用。** 首页的提示词指令可以保存自定义风格；失败任务可先看原因，再决定查原单，还是明确确认一次新生成。
- **公开版词库。** 随包提供本项目编写的离线示例。未附第三方整套提示词、原图包、用户作品或设计参考截图；可通过系统选择器自行导入有使用权的 JSON 或 ZIP。

### 镜头预览

同一组窗边静物随焦距和光圈变化，帮助选择构图；这是离线示意，不是向服务商生成的作品。

| 18 mm · 广角 | 50 mm · 标准 | 100 mm · 特写 |
| :---: | :---: | :---: |
| ![18 mm 窗边静物](mobile/src/assets/lens-preview/window_18_deep.jpg) | ![50 mm 窗边静物](mobile/src/assets/lens-preview/window_50_middle.jpg) | ![100 mm 窗边静物](mobile/src/assets/lens-preview/window_100_open.jpg) |

**升级公开版不用卸载。** 从 GitHub 的 0.14 公开预览版升级时，安装新版 APK 并选「更新」。公开版包名为 `studio.imagelab.mobile.publicpreview`，可与原私有试用版并排安装；不会读取、迁移或删除私有版的作品、草稿和 Key。下载后可核对发布页提供的 SHA-256。

## 致谢

感谢以下作者、整理者和社区贡献者。这里参照[桌面插件的致谢](https://github.com/david-zdw/dsh-image-studio/blob/11eaa07e30dcd85f94da1c1cc27884c182a45ee8/README.md#致谢)，按 Android 版的实际用法列出原作；收录或提供入口不改变原作品的版权。

**图库与提示词 · 打开对应来源时在线读取**

| 资源 | 感谢与出处 |
| --- | --- |
| AI 角色参考图库（姿势／服装／人像） | 感谢原图库作者 **ギア（@giaaibusi）** 和中文版维护者 **anhao**：[中文图库](https://ai-pose-gallery.anhao.app/) · [汉化项目与原站说明](https://github.com/anhao/ai-pose-gallery-zh)。 |
| NavXD 提示词库 | 感谢 **NavXD** 及发布案例的创作者：[图像提示词库](https://navxd.com/prompt-template-library?cat=image)。 |
| GPT-Image2 Prompt Gallery | 感谢**苍何（freestylefly）**与案例原作者：[画廊](https://gpt-image2.canghe.ai/#gallery) · [项目与上游致谢](https://github.com/freestylefly/awesome-gpt-image-2)。 |
| UPMA Prompt Atlas | 感谢 **UPMA** 与案例贡献者：[灵感图谱](https://www.upma.cn/image-prompts)。 |
| 墨图 AI | 感谢**墨图 AI** 与原帖作者：[AI 绘画提示词库](https://motuart.com/prompts)。 |

**可选资源包 · 不随安装包分发**

- 感谢**黑鹤**整理 ComfyUI 风格提示词与情绪卡：[整理者提供的原始资源](https://pan.quark.cn/s/8e9f47e61174) · [可选资源包 v2](https://github.com/david-zdw/dsh-image-studio/releases/tag/comfyui-pack-v2)。
- 感谢 **yang0** 创作手绘风格、版式与配色库：[handraw-style 原项目](https://github.com/yang0/handraw-style) · [可选资源包 v1](https://github.com/david-zdw/dsh-image-studio/releases/tag/handraw-pack-v1)。

**移植、设计与随包素材**

- 感谢 **David** 的[桌面生图工作台](https://github.com/david-zdw/dsh-image-studio)提供通道规则和资源适配；感谢 [Open Storyboard Canvas（ganbo-gab）](https://github.com/ganbo-gab/open-storyboard-canvas) 及其上游 [Storyboard-Copilot（痕继痕迹 / henjicc）](https://github.com/henjicc/Storyboard-Copilot)。桌面插件参考了其分镜工具，Agnes 通道沿用了请求约定。**Android 公开版的 15 条分镜等示例和 30 条风格／情绪示例均为本项目另写**，不是上述第三方词库的摘录。
- 感谢 [DSH Go（ccch1mneyyy）](https://github.com/ccch1mneyyy/dsh-Go/tree/f1e83213f41564decb1d544be84cc0ffd20db632) 和 [PiPilot（CikeSeven）](https://github.com/CikeSeven/pi_pilot) 提供面板与动效参考；感谢 [Lucide](https://github.com/lucide-icons/lucide/blob/0.468.0/icons/heart.svg) 与 [Feather（Cole Bemis）](https://github.com/feathericons/feather) 提供收藏心形图标的设计来源。
- 感谢在 Unsplash 分享[山景原照](https://images.unsplash.com/photo-1506905925346-21bda4d32df4)的摄影师。这是 APK 内置的示例照片，不是模型出图；原图地址已核对，摄影师姓名尚未核实（[使用许可](https://unsplash.com/license)）。上面的窗边静物则是[本项目离线绘制的镜头示意图](mobile/tools/lens-preview/CREDITS.md)。
- 感谢 [React Native](https://github.com/facebook/react-native)、[Hermes](https://github.com/facebook/hermes) 及其他开源项目。参见[完整素材致谢与许可范围](docs/CREDITS.md)和[开源依赖逐项地址](docs/DEPENDENCIES.md)。

本项目不是 DeepSeek、任何生图服务商或 DSH Go 的官方客户端。
