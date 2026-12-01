# 素材与作者致谢

感谢让这款工作台得以实现的作者、整理者、译者与开源项目。下面按 Android **公开预览版**实际使用资源的方式说明，并给出可以回到原作的地址。归属梳理参考桌面生图工作台的[致谢与来源说明](https://github.com/david-zdw/dsh-image-studio/blob/11eaa07e30dcd85f94da1c1cc27884c182a45ee8/README.md#致谢)，但两个版本收录的内容并不相同。

## 在线图库与提示词

这些是可选的在线来源，第三方图库、原图和提示词集**不随源码或 APK 分发**。灵感页默认选中本项目的两组离线示例；打开在线来源时才按需读取。以下站点和整理者帮助大家找到作品，并不因此成为每张图片或每条提示词的作者。使用具体条目时，请参考原帖署名及使用条件。

| 来源 | 感谢与地址 | Android 中的用途 |
| --- | --- | --- |
| AI 角色参考图库（中文版） | 感谢原作者 **ギア（@giaaibusi）** 的[姿势库](https://ai-pose-gallery.pages.dev/)、[服装库](https://ai-costume-gallery.pages.dev/)和[人像库](https://ai-portrait-gallery.pages.dev/)；感谢 **anhao（Alone88）** 翻译整理：[中文站](https://ai-pose-gallery.anhao.app/) · [项目与版权说明](https://github.com/anhao/ai-pose-gallery-zh)。 | 从中文站读取这三套索引及相应参考图；不是把中文版站点的所有扩展库打进应用。 |
| NavXD 提示词库 | 感谢 **NavXD** 社区和发布图文的创作者：[生图模板目录](https://navxd.com/prompt-template-library?cat=image)。 | 按分类和条件浏览公开生图案例；更多筛选可回原站。 |
| GPT-Image2 Prompt Gallery（苍何图集） | 感谢**苍何（freestylefly）**整理，以及贡献案例的原作者：[画廊](https://gpt-image2.canghe.ai/#gallery) · [开源项目](https://github.com/freestylefly/awesome-gpt-image-2)。该项目[列出的数据上游](https://github.com/freestylefly/awesome-gpt-image-2/blob/0999cbfa1f860086db384602ee5ee5485671cb58/README.zh-CN.md#致谢与来源说明)包括 [YouMind](https://youmind.com/gpt-image-2-prompts)（[公开库](https://github.com/YouMind-OpenLab/awesome-gpt-image-2)）与 [OpenNana](https://opennana.com/awesome-prompt-gallery?model=ChatGPT)，一并致谢。 | Android 读取苍何站点的案例索引；不把 YouMind、OpenNana 当作独立直连来源。 |
| UPMA Prompt Atlas（UPMA 灵感图谱） | 感谢 **UPMA** 与原案例作者：[图像提示词目录](https://www.upma.cn/image-prompts)。 | 按类型、风格和场景浏览案例与提示词。 |
| 墨图 AI 提示词库 | 感谢**墨图 AI** 和每篇作品的发布者：[公开目录](https://motuart.com/prompts) · [摄影／电影专题示例](https://motuart.com/prompts/cinematic)。 | 浏览主题目录，打开条目时读取完整提示词。 |

## 手动下载或导入的资源包

- **ComfyUI 风格／情绪卡。** 感谢**黑鹤**整理：[原始分享](https://pan.quark.cn/s/8e9f47e61174)。桌面项目提供[可选 v2 资源包及说明](https://github.com/david-zdw/dsh-image-studio/releases/tag/comfyui-pack-v2)，含 397 条风格、3,549 条情绪卡和对应示例图。原包不随本仓或 APK 分发；这里的「ComfyUI」是资源包名称，不表示应用内置了 ComfyUI 运行时。
- **手绘风格库。** 感谢 **yang0（杨凌）** 创作的 [handraw-style](https://github.com/yang0/handraw-style)。桌面项目提供[可选 v1 资源包及说明](https://github.com/david-zdw/dsh-image-studio/releases/tag/handraw-pack-v1)，含 372 个风格、170 个版式和 36 个主题色。不预装，仅在用户主动选择时获取。

两包均由桌面项目整理发布，打包发布者不是原素材的版权人。用户也可以自行导入有权使用的资源；导入不改变原授权。

## 桌面移植与分镜来源

- 感谢 **David（david-zdw）** 的 [dsh-image-studio 生图工作台](https://github.com/david-zdw/dsh-image-studio)。Android 移植了通道规则、请求映射和部分目录适配代码；保留 [core 的 MIT 声明](../mobile/src/core/LICENSE)和 [library 的 MIT 声明](../mobile/src/library/LICENSE)。MIT 覆盖相应代码，不覆盖从外站取得的图片或第三方词库。
- 感谢 **ganbo-gab** 的 [Open Storyboard Canvas](https://github.com/ganbo-gab/open-storyboard-canvas)，以及该项目[明确致谢的上游](https://github.com/ganbo-gab/open-storyboard-canvas#开源协议与上游归属) **痕继痕迹 / henjicc** 的 [Storyboard-Copilot](https://github.com/henjicc/Storyboard-Copilot)。Agnes 通道沿用了相同的[请求约定](../mobile/src/core/providers.js#L1-L9)。桌面插件使用过该项目的分镜、全景和工具提示词；**公开 Android 版未转载那 15 条原文**。
- 此版本随附的 [15 条分镜、全景、修图示例](../mobile/src/library/storyboard.js)和 [30 条风格、情绪示例](../mobile/src/library/comfy-text.json)均为本项目另写的离线内容，既非上述分镜项目的原文，也非黑鹤分享的第三方词库。

## 摄影、图标、设计与声音

| 内容 | 感谢与地址 | 使用范围 |
| --- | --- | --- |
| 「云海边缘」山景照片 | 感谢分享这幅作品的摄影师：[Unsplash 原始照片](https://images.unsplash.com/photo-1506905925346-21bda4d32df4) · [Unsplash License](https://unsplash.com/license)。现可确认原图，但尚未核实摄影师姓名及作品页；如能提供作者的原始发布记录，欢迎[补充署名](https://github.com/david-zdw/AI-Image-Studio/issues/new)。 | 公开 APK 内置的示例摄影，不是本应用或生图模型的作品。 |
| 收藏心形 | 感谢 **Lucide Contributors** 的 [Lucide Heart 0.468.0](https://github.com/lucide-icons/lucide/blob/0.468.0/icons/heart.svg)，以及 **Cole Bemis** 的 [Feather](https://github.com/feathericons/feather)。 | 收藏与未收藏沿用同一轮廓，选中时填色；保留 [Lucide ISC / Feather MIT 署名与许可](../mobile/android/app/src/main/assets/notices/lucide-heart.txt)。 |
| 面板层级、分段选择与动效 | 感谢 **ccch1mneyyy** 的 [DSH Go v1.5.0](https://github.com/ccch1mneyyy/dsh-Go/tree/f1e83213f41564decb1d544be84cc0ffd20db632)，以及其[面板](https://github.com/ccch1mneyyy/dsh-Go/blob/f1e83213f41564decb1d544be84cc0ffd20db632/app/lib/ui/common/app_sheet.dart)和[动效](https://github.com/ccch1mneyyy/dsh-Go/blob/f1e83213f41564decb1d544be84cc0ffd20db632/app/lib/ui/theme/motion.dart)注明的上游 **CikeSeven** 的 [PiPilot](https://github.com/CikeSeven/pi_pilot)。 | Android 以 React Native 和原生 View 实现轻磨砂面板与动效；保留[引用材料的 PiPilot MIT 声明](../mobile/android/app/src/main/assets/notices/motion-reference.txt)。未分发 DSH Go 的 Dart 源码、品牌图、官方截图或宣传素材。 |
| 启动图标、镜头预览与刻度声 | 旧版山形标记来自 [David 的桌面插件](https://github.com/david-zdw/dsh-image-studio)；现用图标据项目选定的 GPT 生图原稿适配 Android 遮罩。窗边静物和机械刻度声为本项目生成：[素材记录](../mobile/android/app/src/main/assets/notices/artwork.txt) · [镜头素材的制法](../mobile/tools/lens-preview/CREDITS.md)。 | 11 档焦距 × 5 档景深的静物是程序绘制的取景示意，未使用外部照片或录音。源码所附开发画板也由本项目绘制，不随公开 APK 分发。 |

### 只用于早期设计对照，未随应用分发

- 感谢 **Benjamin Voros** 的[银河与雪峰（Unsplash 原图）](https://images.unsplash.com/photo-1519681393784-d120267933ba)和 **Kalen Emsley** 的[日光山谷（Unsplash 作品页）](https://unsplash.com/photos/snow-capped-mountains-with-valley-and-forest-Bkci_8qcdvQ)。它们只出现在早期方案对照中，不属于 APK 内置照片，也不是用户作品。
- 感谢 **Detail Technologies B.V.** 的 [Detail](https://apps.apple.com/app/id1673518618) 与 **Cosmos Entity** 的 [Cosmos](https://apps.apple.com/app/id1577975475)。早期参考板查看过两款应用在 App Store 公开展示的截图；本仓和 APK 均不分发那些截图、图标或品牌素材。
- 感谢微软的 [Fluent Acrylic 材质指南](https://learn.microsoft.com/zh-cn/windows/apps/design/style/acrylic)。雾青面板参考了它用透光、染色和细颗粒区分层级的思路，没有使用 Windows 的控件。纸白留白和浮动底栏也参考过[网易云音乐](https://music.163.com/)与用户提供的 LX Music Bridge 界面；后者没有可核对的公开原帖，未转载截图或音乐封面。
- 早期方案还讨论过[深泽直人的产品设计](https://naotofukasawa.com/cn/news/1944/)与 [Otl Aicher 的视觉索引（乌尔姆设计学院档案馆）](https://hfg-archiv.museumulm.de/hfg-sammlung/werknachlaesse/nachlass-otl-aicher/)。感谢两位设计者；项目借鉴的是交互思路，没有使用他们的作品图片或图形符号。

## 软件、工具与服务

- 感谢 [DejaVu Fonts](https://github.com/dejavu-fonts/dejavu-fonts)：开发用[镜头校验拼图脚本](../mobile/tools/bake-lens-preview.py#L302-L319)优先用 DejaVu Sans 标英文，找不到时回退到 Pillow 默认字体。手机里的静物样张不含这些标注，也不随包分发字体文件。

- 感谢 [React](https://react.dev/)、[React Native](https://github.com/facebook/react-native)、[Hermes](https://github.com/facebook/hermes)、[AndroidX](https://developer.android.com/jetpack/androidx)、[Fresco](https://github.com/facebook/fresco)、[OkHttp](https://github.com/square/okhttp) 与 [Jackson](https://github.com/FasterXML/jackson-core) 等项目。**[开源依赖逐项致谢与版本地址](DEPENDENCIES.md)** 列出了本版随包的 25 个 JS 包、Android 构建解析的 86 个 Maven 坐标，以及原生组件和开发工具来源。
- 许可查阅：[随包 JS 声明的生成方式](../mobile/tools/npm-notices.cjs) · [原生依赖清单](../mobile/android/app/src/main/assets/notices/native-dependencies.txt) · [原生许可与 NOTICE 全文](../mobile/android/app/src/main/assets/notices/native-dependency-licenses.txt)。APK 中的对应声明位于 `assets/notices/`。
- 以下是支持连接的**服务**，不是随包模型或素材授权： [Agnes](https://apihub.agnes-ai.cn)、[OpenAI](https://platform.openai.com/docs/guides/image-generation)、[xAI / Grok](https://docs.x.ai/)、[MiniMax](https://platform.minimax.io/)、[火山方舟 / 豆包 Seedream](https://www.volcengine.com/product/ark)、[Google / Gemini](https://ai.google.dev/gemini-api/docs/image-generation)。第七个通道是用户自配的 OpenAI 兼容地址，不对应某一家服务商。

致谢不代表上述作者为本应用背书，也不代表他们授权转载。第三方作品遵循各自的条款；本项目未另行标注的内容也没有统一的仓库级许可证。请只导入、上传、生成或分享自己有权使用的内容。
