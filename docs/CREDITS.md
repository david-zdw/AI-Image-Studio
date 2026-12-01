# 素材、来源与许可范围

公开仓库存放 Android 客户端源码和随包资源，不是第三方素材的总授权书。每项已有许可继续有效；未另行标注的项目内容未授予仓库级通用许可证。

| 内容 | 来源与范围 |
| --- | --- |
| 通道规则、协议和部分资源适配代码 | 由 [david-zdw/dsh-image-studio](https://github.com/david-zdw/dsh-image-studio) 移植、适配。保留 [core 的 MIT 声明](../mobile/src/core/LICENSE) 和 [library 的 MIT 声明](../mobile/src/library/LICENSE)。这些声明不包含外部图片或第三方词库。 |
| 离线文字示例 | 为公开版独立编写：[15 条分镜、全景和修图示例](../mobile/src/library/storyboard.js)、[30 条风格与情绪示例](../mobile/src/library/comfy-text.json)。在线目录、用户自行导入及按需获取的第三方包由各自权利人授权，不随源码或预览 APK 再分发。 |
| 启动图标、示例画板、滚轮声与镜头预览 | 图标基于项目选定的生成原稿；焦距/景深样张及刻度声由项目生成。源码中的案例学习图也是程序绘制的开发素材，不随公开 APK 分发。详见 [素材说明](../mobile/android/app/src/main/assets/notices/artwork.txt) 及 [镜头预览说明](../mobile/tools/lens-preview/CREDITS.md)。 |
| 内置山景照片 | [Unsplash 原图](https://images.unsplash.com/photo-1506905925346-21bda4d32df4)，使用条件见 [Unsplash License](https://unsplash.com/license)。该照片不是模型作品。 |
| 收藏心形 | [Lucide Heart 0.468.0](https://github.com/lucide-icons/lucide/blob/0.468.0/icons/heart.svg)；保留 [Lucide ISC / Feather MIT 全文与署名](../mobile/android/app/src/main/assets/notices/lucide-heart.txt)。 |
| 面板与动效设计参考 | [DSH Go v1.5.0](https://github.com/ccch1mneyyy/dsh-Go/tree/f1e83213f41564decb1d544be84cc0ffd20db632) 和其标明的上游贡献。项目使用 React Native 与原生 Android View；不分发该项目的 Dart 源码、官方截图、品牌图或宣传素材。见 [动效参考声明](../mobile/android/app/src/main/assets/notices/motion-reference.txt)。 |
| 客户端运行时依赖 | 打包时由 [JS 声明生成器](../mobile/tools/npm-notices.cjs) 从实际 Metro source map 汇集随包模块的 LICENSE/NOTICE。Android/JVM/原生依赖另见 [原生依赖清单](../mobile/android/app/src/main/assets/notices/native-dependencies.txt)。这些声明随 APK 放在 `assets/notices/`。 |

首次使用不需要下载外部图库，提供者名称仅用于说明所连接的服务，不表示官方合作或背书。请只导入、上传和分享有权使用的内容。
