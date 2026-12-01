# 开源依赖致谢 · 0.18.0-public-preview

感谢以下项目的作者、贡献者与维护者。这里列的是让客户端运行起来的软件；摄影、图标、图库、提示词及设计参考另见[素材与作者致谢](CREDITS.md)。

## JavaScript：随包模块

以下 25 项直接读取自本版 APK 的 `assets/notices/JS-NOTICES.txt`。每个包名链接到 npm 的对应版本页，可从该页查看维护者和源代码仓库。未将仅供开发的 npm 包算作随包模块。

| 项目／版本地址 | 版本 | 许可证标识 |
| --- | --- | --- |
| [@babel/runtime](https://www.npmjs.com/package/@babel/runtime/v/7.29.16) | `7.29.16` | MIT |
| [@react-native/assets-registry](https://www.npmjs.com/package/@react-native/assets-registry/v/0.76.9) | `0.76.9` | MIT |
| [@react-native/js-polyfills](https://www.npmjs.com/package/@react-native/js-polyfills/v/0.76.9) | `0.76.9` | MIT |
| [@react-native/normalize-colors](https://www.npmjs.com/package/@react-native/normalize-colors/v/0.76.9) | `0.76.9` | MIT |
| [@react-native/virtualized-lists](https://www.npmjs.com/package/@react-native/virtualized-lists/v/0.76.9) | `0.76.9` | MIT |
| [abort-controller](https://www.npmjs.com/package/abort-controller/v/3.0.0) | `3.0.0` | MIT |
| [base64-js](https://www.npmjs.com/package/base64-js/v/1.5.1) | `1.5.1` | MIT |
| [buffer](https://www.npmjs.com/package/buffer/v/5.7.1) | `5.7.1` | MIT |
| [event-target-shim](https://www.npmjs.com/package/event-target-shim/v/5.0.1) | `5.0.1` | MIT |
| [ieee754](https://www.npmjs.com/package/ieee754/v/1.2.1) | `1.2.1` | BSD-3-Clause |
| [invariant](https://www.npmjs.com/package/invariant/v/2.2.4) | `2.2.4` | MIT |
| [memoize-one](https://www.npmjs.com/package/memoize-one/v/5.2.1) | `5.2.1` | MIT |
| [metro-runtime](https://www.npmjs.com/package/metro-runtime/v/0.81.5) | `0.81.5` | MIT |
| [nullthrows](https://www.npmjs.com/package/nullthrows/v/1.1.1) | `1.1.1` | MIT |
| [promise](https://www.npmjs.com/package/promise/v/8.3.0) | `8.3.0` | MIT |
| [punycode](https://www.npmjs.com/package/punycode/v/2.3.1) | `2.3.1` | MIT |
| [react](https://www.npmjs.com/package/react/v/18.3.1) | `18.3.1` | MIT |
| [react-native](https://www.npmjs.com/package/react-native/v/0.76.9) | `0.76.9` | MIT |
| [react-native-url-polyfill](https://www.npmjs.com/package/react-native-url-polyfill/v/2.0.0) | `2.0.0` | MIT |
| [regenerator-runtime](https://www.npmjs.com/package/regenerator-runtime/v/0.13.11) | `0.13.11` | MIT |
| [scheduler](https://www.npmjs.com/package/scheduler/v/0.24.0-canary-efb381bbf-20230505) | `0.24.0-canary-efb381bbf-20230505` | MIT |
| [stacktrace-parser](https://www.npmjs.com/package/stacktrace-parser/v/0.1.11) | `0.1.11` | MIT |
| [webidl-conversions](https://www.npmjs.com/package/webidl-conversions/v/5.0.0) | `5.0.0` | BSD-2-Clause |
| [whatwg-fetch](https://www.npmjs.com/package/whatwg-fetch/v/3.6.20) | `3.6.20` | MIT |
| [whatwg-url-without-unicode](https://www.npmjs.com/package/whatwg-url-without-unicode/v/8.0.0-3) | `8.0.0-3` | MIT |

## Android：构建解析的 Maven 依赖

感谢 AndroidX、React Native、Hermes、Fresco、Square、FasterXML、JetBrains、Google 等项目及其上游贡献者。下表列出本版 Android Gradle Plugin 记录的 86 个 Maven 坐标；每个链接指向 Google Maven 或 Maven Central 的对应版本 POM。它们是构建输入，其中包括两个仅约束版本的 BOM，不表示每个坐标都有独立代码进入 APK。

项目分组、原生子组件及核验范围见[原生依赖清单](../mobile/android/app/src/main/assets/notices/native-dependencies.txt)；版权、许可和例外条款见[原生许可与 NOTICE 全文](../mobile/android/app/src/main/assets/notices/native-dependency-licenses.txt)。

| 项目／版本地址 | 版本 |
| --- | --- |
| [androidx.activity:activity](https://dl.google.com/dl/android/maven2/androidx/activity/activity/1.6.0/activity-1.6.0.pom) | `1.6.0` |
| [androidx.annotation:annotation](https://dl.google.com/dl/android/maven2/androidx/annotation/annotation/1.6.0/annotation-1.6.0.pom) | `1.6.0` |
| [androidx.annotation:annotation-experimental](https://dl.google.com/dl/android/maven2/androidx/annotation/annotation-experimental/1.3.0/annotation-experimental-1.3.0.pom) | `1.3.0` |
| [androidx.annotation:annotation-jvm](https://dl.google.com/dl/android/maven2/androidx/annotation/annotation-jvm/1.6.0/annotation-jvm-1.6.0.pom) | `1.6.0` |
| [androidx.appcompat:appcompat](https://dl.google.com/dl/android/maven2/androidx/appcompat/appcompat/1.6.1/appcompat-1.6.1.pom) | `1.6.1` |
| [androidx.appcompat:appcompat-resources](https://dl.google.com/dl/android/maven2/androidx/appcompat/appcompat-resources/1.6.1/appcompat-resources-1.6.1.pom) | `1.6.1` |
| [androidx.arch.core:core-common](https://dl.google.com/dl/android/maven2/androidx/arch/core/core-common/2.1.0/core-common-2.1.0.pom) | `2.1.0` |
| [androidx.arch.core:core-runtime](https://dl.google.com/dl/android/maven2/androidx/arch/core/core-runtime/2.1.0/core-runtime-2.1.0.pom) | `2.1.0` |
| [androidx.autofill:autofill](https://dl.google.com/dl/android/maven2/androidx/autofill/autofill/1.1.0/autofill-1.1.0.pom) | `1.1.0` |
| [androidx.collection:collection](https://dl.google.com/dl/android/maven2/androidx/collection/collection/1.1.0/collection-1.1.0.pom) | `1.1.0` |
| [androidx.concurrent:concurrent-futures](https://dl.google.com/dl/android/maven2/androidx/concurrent/concurrent-futures/1.0.0/concurrent-futures-1.0.0.pom) | `1.0.0` |
| [androidx.core:core](https://dl.google.com/dl/android/maven2/androidx/core/core/1.9.0/core-1.9.0.pom) | `1.9.0` |
| [androidx.core:core-ktx](https://dl.google.com/dl/android/maven2/androidx/core/core-ktx/1.9.0/core-ktx-1.9.0.pom) | `1.9.0` |
| [androidx.cursoradapter:cursoradapter](https://dl.google.com/dl/android/maven2/androidx/cursoradapter/cursoradapter/1.0.0/cursoradapter-1.0.0.pom) | `1.0.0` |
| [androidx.customview:customview](https://dl.google.com/dl/android/maven2/androidx/customview/customview/1.0.0/customview-1.0.0.pom) | `1.0.0` |
| [androidx.drawerlayout:drawerlayout](https://dl.google.com/dl/android/maven2/androidx/drawerlayout/drawerlayout/1.0.0/drawerlayout-1.0.0.pom) | `1.0.0` |
| [androidx.emoji2:emoji2](https://dl.google.com/dl/android/maven2/androidx/emoji2/emoji2/1.2.0/emoji2-1.2.0.pom) | `1.2.0` |
| [androidx.emoji2:emoji2-views-helper](https://dl.google.com/dl/android/maven2/androidx/emoji2/emoji2-views-helper/1.2.0/emoji2-views-helper-1.2.0.pom) | `1.2.0` |
| [androidx.fragment:fragment](https://dl.google.com/dl/android/maven2/androidx/fragment/fragment/1.3.6/fragment-1.3.6.pom) | `1.3.6` |
| [androidx.interpolator:interpolator](https://dl.google.com/dl/android/maven2/androidx/interpolator/interpolator/1.0.0/interpolator-1.0.0.pom) | `1.0.0` |
| [androidx.lifecycle:lifecycle-common](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-common/2.5.1/lifecycle-common-2.5.1.pom) | `2.5.1` |
| [androidx.lifecycle:lifecycle-livedata](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-livedata/2.0.0/lifecycle-livedata-2.0.0.pom) | `2.0.0` |
| [androidx.lifecycle:lifecycle-livedata-core](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-livedata-core/2.5.1/lifecycle-livedata-core-2.5.1.pom) | `2.5.1` |
| [androidx.lifecycle:lifecycle-process](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-process/2.4.1/lifecycle-process-2.4.1.pom) | `2.4.1` |
| [androidx.lifecycle:lifecycle-runtime](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-runtime/2.5.1/lifecycle-runtime-2.5.1.pom) | `2.5.1` |
| [androidx.lifecycle:lifecycle-viewmodel](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-viewmodel/2.5.1/lifecycle-viewmodel-2.5.1.pom) | `2.5.1` |
| [androidx.lifecycle:lifecycle-viewmodel-savedstate](https://dl.google.com/dl/android/maven2/androidx/lifecycle/lifecycle-viewmodel-savedstate/2.5.1/lifecycle-viewmodel-savedstate-2.5.1.pom) | `2.5.1` |
| [androidx.loader:loader](https://dl.google.com/dl/android/maven2/androidx/loader/loader/1.0.0/loader-1.0.0.pom) | `1.0.0` |
| [androidx.resourceinspection:resourceinspection-annotation](https://dl.google.com/dl/android/maven2/androidx/resourceinspection/resourceinspection-annotation/1.0.1/resourceinspection-annotation-1.0.1.pom) | `1.0.1` |
| [androidx.savedstate:savedstate](https://dl.google.com/dl/android/maven2/androidx/savedstate/savedstate/1.2.0/savedstate-1.2.0.pom) | `1.2.0` |
| [androidx.startup:startup-runtime](https://dl.google.com/dl/android/maven2/androidx/startup/startup-runtime/1.1.1/startup-runtime-1.1.1.pom) | `1.1.1` |
| [androidx.swiperefreshlayout:swiperefreshlayout](https://dl.google.com/dl/android/maven2/androidx/swiperefreshlayout/swiperefreshlayout/1.1.0/swiperefreshlayout-1.1.0.pom) | `1.1.0` |
| [androidx.tracing:tracing](https://dl.google.com/dl/android/maven2/androidx/tracing/tracing/1.1.0/tracing-1.1.0.pom) | `1.1.0` |
| [androidx.vectordrawable:vectordrawable](https://dl.google.com/dl/android/maven2/androidx/vectordrawable/vectordrawable/1.1.0/vectordrawable-1.1.0.pom) | `1.1.0` |
| [androidx.vectordrawable:vectordrawable-animated](https://dl.google.com/dl/android/maven2/androidx/vectordrawable/vectordrawable-animated/1.1.0/vectordrawable-animated-1.1.0.pom) | `1.1.0` |
| [androidx.versionedparcelable:versionedparcelable](https://dl.google.com/dl/android/maven2/androidx/versionedparcelable/versionedparcelable/1.1.1/versionedparcelable-1.1.1.pom) | `1.1.1` |
| [androidx.viewpager:viewpager](https://dl.google.com/dl/android/maven2/androidx/viewpager/viewpager/1.0.0/viewpager-1.0.0.pom) | `1.0.0` |
| [com.facebook.fbjni:fbjni](https://repo.maven.apache.org/maven2/com/facebook/fbjni/fbjni/0.6.0/fbjni-0.6.0.pom) | `0.6.0` |
| [com.facebook.fresco:animated-base](https://repo.maven.apache.org/maven2/com/facebook/fresco/animated-base/3.2.0/animated-base-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:animated-drawable](https://repo.maven.apache.org/maven2/com/facebook/fresco/animated-drawable/3.2.0/animated-drawable-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:animated-gif](https://repo.maven.apache.org/maven2/com/facebook/fresco/animated-gif/3.2.0/animated-gif-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:animated-webp](https://repo.maven.apache.org/maven2/com/facebook/fresco/animated-webp/3.2.0/animated-webp-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:drawee](https://repo.maven.apache.org/maven2/com/facebook/fresco/drawee/3.2.0/drawee-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:fbcore](https://repo.maven.apache.org/maven2/com/facebook/fresco/fbcore/3.2.0/fbcore-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:fresco](https://repo.maven.apache.org/maven2/com/facebook/fresco/fresco/3.2.0/fresco-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:imagepipeline](https://repo.maven.apache.org/maven2/com/facebook/fresco/imagepipeline/3.2.0/imagepipeline-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:imagepipeline-base](https://repo.maven.apache.org/maven2/com/facebook/fresco/imagepipeline-base/3.2.0/imagepipeline-base-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:imagepipeline-native](https://repo.maven.apache.org/maven2/com/facebook/fresco/imagepipeline-native/3.2.0/imagepipeline-native-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:imagepipeline-okhttp3](https://repo.maven.apache.org/maven2/com/facebook/fresco/imagepipeline-okhttp3/3.2.0/imagepipeline-okhttp3-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:memory-type-ashmem](https://repo.maven.apache.org/maven2/com/facebook/fresco/memory-type-ashmem/3.2.0/memory-type-ashmem-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:memory-type-java](https://repo.maven.apache.org/maven2/com/facebook/fresco/memory-type-java/3.2.0/memory-type-java-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:memory-type-native](https://repo.maven.apache.org/maven2/com/facebook/fresco/memory-type-native/3.2.0/memory-type-native-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:middleware](https://repo.maven.apache.org/maven2/com/facebook/fresco/middleware/3.2.0/middleware-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:nativeimagefilters](https://repo.maven.apache.org/maven2/com/facebook/fresco/nativeimagefilters/3.2.0/nativeimagefilters-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:nativeimagetranscoder](https://repo.maven.apache.org/maven2/com/facebook/fresco/nativeimagetranscoder/3.2.0/nativeimagetranscoder-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:soloader](https://repo.maven.apache.org/maven2/com/facebook/fresco/soloader/3.2.0/soloader-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:ui-common](https://repo.maven.apache.org/maven2/com/facebook/fresco/ui-common/3.2.0/ui-common-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:vito-options](https://repo.maven.apache.org/maven2/com/facebook/fresco/vito-options/3.2.0/vito-options-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:vito-renderer](https://repo.maven.apache.org/maven2/com/facebook/fresco/vito-renderer/3.2.0/vito-renderer-3.2.0.pom) | `3.2.0` |
| [com.facebook.fresco:webpsupport](https://repo.maven.apache.org/maven2/com/facebook/fresco/webpsupport/3.2.0/webpsupport-3.2.0.pom) | `3.2.0` |
| [com.facebook.infer.annotation:infer-annotation](https://repo.maven.apache.org/maven2/com/facebook/infer/annotation/infer-annotation/0.18.0/infer-annotation-0.18.0.pom) | `0.18.0` |
| [com.facebook.react:hermes-android](https://repo.maven.apache.org/maven2/com/facebook/react/hermes-android/0.76.9/hermes-android-0.76.9.pom) | `0.76.9` |
| [com.facebook.react:react-android](https://repo.maven.apache.org/maven2/com/facebook/react/react-android/0.76.9/react-android-0.76.9.pom) | `0.76.9` |
| [com.facebook.soloader:annotation](https://repo.maven.apache.org/maven2/com/facebook/soloader/annotation/0.12.1/annotation-0.12.1.pom) | `0.12.1` |
| [com.facebook.soloader:nativeloader](https://repo.maven.apache.org/maven2/com/facebook/soloader/nativeloader/0.12.1/nativeloader-0.12.1.pom) | `0.12.1` |
| [com.facebook.soloader:soloader](https://repo.maven.apache.org/maven2/com/facebook/soloader/soloader/0.12.1/soloader-0.12.1.pom) | `0.12.1` |
| [com.facebook.yoga:proguard-annotations](https://repo.maven.apache.org/maven2/com/facebook/yoga/proguard-annotations/1.19.0/proguard-annotations-1.19.0.pom) | `1.19.0` |
| [com.fasterxml.jackson:jackson-bom](https://repo.maven.apache.org/maven2/com/fasterxml/jackson/jackson-bom/2.18.3/jackson-bom-2.18.3.pom)（BOM） | `2.18.3` |
| [com.fasterxml.jackson.core:jackson-core](https://repo.maven.apache.org/maven2/com/fasterxml/jackson/core/jackson-core/2.18.3/jackson-core-2.18.3.pom) | `2.18.3` |
| [com.google.code.findbugs:jsr305](https://repo.maven.apache.org/maven2/com/google/code/findbugs/jsr305/3.0.2/jsr305-3.0.2.pom) | `3.0.2` |
| [com.google.guava:listenablefuture](https://repo.maven.apache.org/maven2/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.pom) | `1.0` |
| [com.parse.bolts:bolts-tasks](https://repo.maven.apache.org/maven2/com/parse/bolts/bolts-tasks/1.4.0/bolts-tasks-1.4.0.pom) | `1.4.0` |
| [com.squareup.okhttp3:okhttp](https://repo.maven.apache.org/maven2/com/squareup/okhttp3/okhttp/4.9.2/okhttp-4.9.2.pom) | `4.9.2` |
| [com.squareup.okhttp3:okhttp-urlconnection](https://repo.maven.apache.org/maven2/com/squareup/okhttp3/okhttp-urlconnection/4.9.2/okhttp-urlconnection-4.9.2.pom) | `4.9.2` |
| [com.squareup.okio:okio](https://repo.maven.apache.org/maven2/com/squareup/okio/okio/2.9.0/okio-2.9.0.pom) | `2.9.0` |
| [javax.inject:javax.inject](https://repo.maven.apache.org/maven2/javax/inject/javax.inject/1/javax.inject-1.pom) | `1` |
| [org.jetbrains:annotations](https://repo.maven.apache.org/maven2/org/jetbrains/annotations/13.0/annotations-13.0.pom) | `13.0` |
| [org.jetbrains.kotlin:kotlin-annotations-jvm](https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-annotations-jvm/1.3.72/kotlin-annotations-jvm-1.3.72.pom) | `1.3.72` |
| [org.jetbrains.kotlin:kotlin-stdlib](https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib/1.9.25/kotlin-stdlib-1.9.25.pom) | `1.9.25` |
| [org.jetbrains.kotlin:kotlin-stdlib-common](https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib-common/1.9.25/kotlin-stdlib-common-1.9.25.pom) | `1.9.25` |
| [org.jetbrains.kotlin:kotlin-stdlib-jdk7](https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib-jdk7/1.8.21/kotlin-stdlib-jdk7-1.8.21.pom) | `1.8.21` |
| [org.jetbrains.kotlin:kotlin-stdlib-jdk8](https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-stdlib-jdk8/1.8.21/kotlin-stdlib-jdk8-1.8.21.pom) | `1.8.21` |
| [org.jetbrains.kotlinx:kotlinx-coroutines-android](https://repo.maven.apache.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-android/1.6.1/kotlinx-coroutines-android-1.6.1.pom) | `1.6.1` |
| [org.jetbrains.kotlinx:kotlinx-coroutines-bom](https://repo.maven.apache.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-bom/1.6.1/kotlinx-coroutines-bom-1.6.1.pom)（BOM） | `1.6.1` |
| [org.jetbrains.kotlinx:kotlinx-coroutines-core](https://repo.maven.apache.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-core/1.6.1/kotlinx-coroutines-core-1.6.1.pom) | `1.6.1` |
| [org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm](https://repo.maven.apache.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.6.1/kotlinx-coroutines-core-jvm-1.6.1.pom) | `1.6.1` |

## 预编译原生库的上游

- 感谢 [React Native](https://github.com/facebook/react-native/tree/v0.76.9) 与 [Hermes](https://github.com/facebook/hermes/tree/5b4aa20c719830dcf5684832b89a6edb95ac3d64) 团队。另感谢底层使用的 [Boost](https://www.boost.org/)、[double-conversion](https://github.com/google/double-conversion)、[fast_float](https://github.com/fastfloat/fast_float)、[fmt](https://github.com/fmtlib/fmt)、[Folly](https://github.com/facebook/folly)、[glog](https://github.com/google/glog) 以及 [Yoga](https://github.com/facebook/react-native/tree/v0.76.9/packages/react-native/ReactCommon/yoga)。[版本依据和集成目录](https://github.com/facebook/react-native/tree/v0.76.9/packages/react-native/ReactAndroid/src/main/jni/third-party)。
- 感谢 [Fresco](https://github.com/facebook/fresco/tree/v3.2.0)、[GIFLIB](https://sourceforge.net/projects/giflib/)、[WebP](https://github.com/webmproject/libwebp/tree/v1.3.2)、[libpng](https://github.com/pnggroup/libpng/tree/v1.6.37)、[libjpeg-turbo](https://github.com/libjpeg-turbo/libjpeg-turbo/tree/2.1.5.1) 和 [Independent JPEG Group](https://www.ijg.org/) 对图片解码的贡献。
- 感谢 [LLVM](https://llvm.org/) 与 [Android NDK](https://developer.android.com/ndk)。预编译库内嵌的其他版权方、嵌入的数据和各自条款，以随包的原生许可与 NOTICE 全文为准。

## 构建、素材生成与测试工具

感谢 [Node.js](https://nodejs.org/)、[npm](https://www.npmjs.com/)、[Gradle](https://gradle.org/)、[Android SDK 与 Android Gradle Plugin](https://developer.android.com/build)、[OpenJDK](https://openjdk.org/)、[Metro](https://metrobundler.dev/) 与 [Babel](https://babeljs.io/) 的贡献者；感谢 [JUnit](https://junit.org/junit4/)、[Robolectric](https://robolectric.org/)、[MockWebServer](https://github.com/square/okhttp/tree/parent-4.9.2/mockwebserver) 和 [JSON-java](https://github.com/stleary/JSON-java) 提供测试支持。[Python](https://www.python.org/)、[NumPy](https://numpy.org/) 和 [Pillow](https://python-pillow.org/) 用于生成或校验项目自制素材。工具在此单列，不等同于 APK 的运行时依赖。
