# 构建 Android 公开预览版

## 环境

- Node.js ≥18（推荐 22 或 24）及 npm；JDK 21（`java`、`javac` 均在 PATH）。
- Gradle **8.7**（使用本机 `gradle`，仓库未附 Wrapper），Android SDK Platform **35**、Build Tools **35.0.0**。将 `ANDROID_HOME` 指向 SDK 根目录。
- React Native / Hermes 0.76.9，React 18.3.1；Gradle 使用预编译 AAR，不需要 NDK、CMake、Google Play 服务或 Metro 开发服务器。首次安装依赖需要访问 npm、Google Maven、Maven Central 等上游。

从仓库根目录运行：

```sh
cd mobile
npm ci
cd android
gradle :app:assemblePreview
```

产物：`mobile/android/app/build/outputs/apk/preview/app-preview.apk`。预览变体将生产模式的 JS 编译成 Hermes 字节码并内嵌，安装时不需要电脑。首次设置 SDK 时可在本机建立 `mobile/android/local.properties`，不要提交它。

## 测试

完整测试需要 [Maven Central 上的 org.json:json:20240303](https://repo.maven.apache.org/maven2/org/json/json/20240303/)。将 `LIBRARY_JSON_JAR`、`WAITING_JSON_JAR`、`ALBUM_JSON_JAR` 都设为下载的 `json-20240303.jar` 的绝对路径；同时提供 `ANDROID_HOME`、可运行的 JDK。缺少依赖时某些原生契约测试会跳过或只测有限路径，不能按全量通过统计。

在 `mobile/` 中（macOS/Linux）：

```sh
export WAITING_JSON_JAR="$LIBRARY_JSON_JAR" ALBUM_JSON_JAR="$LIBRARY_JSON_JAR"
node --test --test-reporter=tap test/*.test.mjs
cd android && gradle :app:testPreviewUnitTest
```

Windows PowerShell 示例（从仓库根目录）：

```powershell
$env:WAITING_JSON_JAR = $env:LIBRARY_JSON_JAR
$env:ALBUM_JSON_JAR = $env:LIBRARY_JSON_JAR
Set-Location mobile
npm.cmd ci
if ($LASTEXITCODE) { throw 'npm ci failed' }
$tests = @(Get-ChildItem -File test/*.test.mjs | Sort-Object Name | ForEach-Object FullName)
node --test --test-reporter=tap @tests
if ($LASTEXITCODE) { throw 'Node tests failed' }
Set-Location android
gradle --console=plain :app:assemblePreview :app:testPreviewUnitTest
if ($LASTEXITCODE) { throw 'Android build or tests failed' }
```

JVM 测试使用 JUnit、Robolectric 和本地 MockWebServer。准备依赖时可能联网；这些测试不需要服务商 Key，也不向计费接口下单。

## 签名、安装和复核

- 公开预览标识为 `studio.imagelab.mobile.publicpreview`，与旧版 `studio.imagelab.mobile.preview` 分开存储。公开版不能读取或覆盖旧版数据。不要为安装公开版而卸载旧版。
- GitHub 发布的 APK 使用独立的公开预览版证书，不使用旧试用版的签名。源码构建默认使用**构建机自己的 Android 调试签名**，预览 APK 本身不可调试。自编包只有签名相同才能覆盖已安装的同包名版本。
- 维护者可在本地同时设置 `STUDIO_PUBLIC_KEYSTORE`、`STUDIO_PUBLIC_KEY_ALIAS`、`STUDIO_PUBLIC_STORE_PASSWORD`、`STUDIO_PUBLIC_KEY_PASSWORD` 来指定稳定的分发签名；只设部分变量会停止构建。私钥和口令都不入库，不要把口令写入命令行历史或构建日志。
- GitHub 公开预览版的签名证书 SHA-256：`35d4fad167f1ad1236ea329d2beb41eafcbf198b3a15848b4fd90d3aaa6c1df6`。这是证书指纹，不是 APK 文件哈希。
- 下载时对照该条预发布的 APK SHA-256。Windows 可用 `Get-FileHash <apk> -Algorithm SHA256`；Linux 可用 `sha256sum <apk>`。SDK 的 `apksigner verify --verbose --print-certs <apk>` 可检查签名及证书指纹。
- Windows 的高级校验器是 [`mobile/tools/verify-preview.ps1`](../mobile/tools/verify-preview.ps1)。保留同次构建的 Metro JS、source map 和 Hermes 输出，并提供可信的 `-ExpectedCertificateSha256`；脚本会核对包名、版本、字节码同源、ABI、权限、资源和签名。仅下载 APK 时请按上一条验证，不要求本机重建产生相同字节。
