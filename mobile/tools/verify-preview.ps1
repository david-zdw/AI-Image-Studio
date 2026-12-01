[CmdletBinding()]
param(
    [string]$Apk,
    [string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }),
    [ValidatePattern('^\d+\.\d+\.\d+-public-preview$')][string]$ExpectedVersion,
    [ValidateRange(1,2147483647)][int]$ExpectedCode = 19,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedCertificateSha256,
    [string]$MetroBundle,
    [string]$MetroMap,
    [string]$BuiltHermes
)
$ErrorActionPreference = 'Stop'
# Under Windows PowerShell 5.1 -File, $PSScriptRoot may not be available in parameter defaults.
$verifierRoot = $PSScriptRoot
if (-not $Apk) { $Apk = Join-Path $verifierRoot '../android/app/build/outputs/apk/preview/app-preview.apk' }
if (-not $MetroBundle) { $MetroBundle = Join-Path $verifierRoot '../android/app/build/intermediates/studioJs/index.android.js' }
if (-not $MetroMap) { $MetroMap = Join-Path $verifierRoot '../android/app/build/intermediates/studioJs/index.android.map' }
if (-not $BuiltHermes) { $BuiltHermes = Join-Path $verifierRoot '../android/app/build/generated/studioBundle/assets/index.android.bundle' }
if (-not $ExpectedVersion) {
    $ExpectedVersion = switch ($ExpectedCode) {
        15 { '0.14.0-public-preview' }
        19 { '0.18.0-public-preview' }
        default { throw 'Provide -ExpectedVersion for other public versions.' }
    }
}
if (-not $Sdk) { throw 'Provide -Sdk pointing to the SDK containing build-tools/35.0.0.' }
$Apk = (Resolve-Path -LiteralPath $Apk).Path
$tools = Join-Path (Resolve-Path -LiteralPath $Sdk).Path 'build-tools/35.0.0'
function Invoke-Checked($program, [string[]]$cli) {
    $out = & $program @cli
    if ($LASTEXITCODE -ne 0) { throw "$program returned $LASTEXITCODE" }
    return ($out -join "`n")
}
function Assert-Rule([bool]$ok, [string]$reason) { if (-not $ok) { throw "APK check failed: $reason" } }

function Get-HermesStrings($Entry) {
    # Use the matching RN compiler to read the APK member's actual string table.
    # Binary substring scans confuse exact IDs with longer provider/sheet names.
    $compiler = Join-Path $PSScriptRoot '../node_modules/react-native/sdks/hermesc/win64-bin/hermesc.exe'
    Assert-Rule (Test-Path -LiteralPath $compiler -PathType Leaf) 'install locked mobile dependencies to inspect Hermes bytecode'
    $stage = Join-Path ([IO.Path]::GetTempPath()) ('studio-hermes-' + [guid]::NewGuid().ToString('N') + '.hbc')
    try {
        $inputStream = $Entry.Open()
        try {
            $out = [IO.File]::Open($stage, [IO.FileMode]::CreateNew)
            try { $inputStream.CopyTo($out) } finally { $out.Dispose() }
        } finally { $inputStream.Dispose() }
        $foundTable = $false
        $inTable = $false
        $strings = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
        & $compiler -b -dump-bytecode $stage | ForEach-Object {
            if ($_ -ceq 'Global String Table:') { $foundTable = $true; $inTable = $true }
            elseif ($inTable -and $_ -cmatch '^[is]\d+\[') {
                if ($_ -cmatch '^[is]\d+\[ASCII, [^\]]+\](?: #[0-9A-Fa-f]+)?: (.*)$') { $null = $strings.Add($Matches[1]) }
            } elseif ($inTable) { $inTable = $false }
        }
        Assert-Rule ($LASTEXITCODE -eq 0 -and $foundTable -and $strings.Count -gt 0) 'readable Hermes global string table'
        return ,$strings
    } finally { if ([IO.File]::Exists($stage)) { [IO.File]::Delete($stage) } }
}

function Assert-PackagedHermes($Entry) {
    # Compare the real ZIP member, not its length or a standalone string marker.
    # HBC stores the compiler's input SHA-1 after its 8-byte magic and 4-byte version.
    # Also require SHA-256 equality with the same build's Hermes output to catch stale merges.
    $mobile = (Resolve-Path -LiteralPath (Join-Path $verifierRoot '..')).Path
    $js = (Resolve-Path -LiteralPath $MetroBundle).Path
    $map = (Resolve-Path -LiteralPath $MetroMap).Path
    $built = (Resolve-Path -LiteralPath $BuiltHermes).Path
    $metroHash = (Get-FileHash -LiteralPath $js -Algorithm SHA1).Hash
    $input = $Entry.Open()
    $reader = [IO.BinaryReader]::new($input)
    try {
        $header = $reader.ReadBytes(32)
        Assert-Rule ($header.Length -eq 32) 'truncated Hermes source hash'
        $embedded = [BitConverter]::ToString($header,12,20).Replace('-','')
    } finally { $reader.Dispose() }
    Assert-Rule ($embedded -ceq $metroHash) 'APK Hermes source hash differs from retained Metro JS'
    $input = $Entry.Open()
    $digest = [Security.Cryptography.SHA256]::Create()
    try { $shipped = [BitConverter]::ToString($digest.ComputeHash($input)).Replace('-','') }
    finally { $digest.Dispose(); $input.Dispose() }
    Assert-Rule ($shipped -ceq (Get-FileHash -LiteralPath $built -Algorithm SHA256).Hash) 'APK Hermes bytes differ from retained build output'
    $gate = Join-Path $verifierRoot 'verify-bundle-sources.cjs'
    $jsHash = (Get-FileHash -LiteralPath $js -Algorithm SHA256).Hash.ToLowerInvariant()
    $mapHash = (Get-FileHash -LiteralPath $map -Algorithm SHA256).Hash.ToLowerInvariant()
    $check = (Invoke-Checked 'node' @($gate,$mobile,$js,$map,[string]$ExpectedCode,'--json')) | ConvertFrom-Json
    Assert-Rule ($check.sourceModules -gt 0 -and $check.interactionMarkers -gt 0) 'matching executable Metro factory checks'
    if ($ExpectedCode -ge 17) { Assert-Rule ($check.preview16Checks -gt 0) 'missing 0.16 executable contracts' }
    if ($ExpectedCode -ge 18) { Assert-Rule ($check.preview17Checks -gt 0) 'missing 0.17 executable contracts' }
    Assert-Rule ($metroHash -ceq (Get-FileHash -LiteralPath $js -Algorithm SHA1).Hash -and
        $jsHash -ieq (Get-FileHash -LiteralPath $js -Algorithm SHA256).Hash -and
        $mapHash -ieq (Get-FileHash -LiteralPath $map -Algorithm SHA256).Hash) 'Metro JS or source map changed during verification'
    return [pscustomobject]@{sha256=$shipped.ToLowerInvariant(); jsSha256=$jsHash; mapSha256=$mapHash; checks=$check}
}

function Assert-MechanicalDetent($entry, [string]$sha256) {
    # Validate the actual packaged RIFF, not a name or a generated file on disk.
    $inputStream = $entry.Open(); $buffer = [IO.MemoryStream]::new()
    try { $inputStream.CopyTo($buffer); $wav = $buffer.ToArray() }
    finally { $buffer.Dispose(); $inputStream.Dispose() }
    $ascii = [Text.Encoding]::ASCII
    Assert-Rule ($wav.Length -ge 44 -and $ascii.GetString($wav,0,4) -ceq 'RIFF' -and
        $ascii.GetString($wav,8,4) -ceq 'WAVE' -and [BitConverter]::ToUInt32($wav,4) -eq ($wav.Length - 8)) 'valid 0.17 detent RIFF/WAVE'
    $fmt = $false; $frames = 0
    for ($offset = 12; $offset -lt $wav.Length; $offset = $end) {
        Assert-Rule ($offset + 8 -le $wav.Length) 'complete detent WAV chunk header'
        $tag = $ascii.GetString($wav,$offset,4)
        $size = [BitConverter]::ToUInt32($wav,$offset + 4)
        $payload = $offset + 8
        $end = $payload + [long]$size + ($size % 2)
        Assert-Rule ($end -le $wav.Length) 'bounded detent WAV chunk'
        if ($tag -ceq 'fmt ') {
            Assert-Rule (-not $fmt -and $size -ge 16 -and [BitConverter]::ToUInt16($wav,$payload) -eq 1 -and
                [BitConverter]::ToUInt16($wav,$payload + 2) -eq 1 -and [BitConverter]::ToUInt32($wav,$payload + 4) -eq 48000 -and
                [BitConverter]::ToUInt32($wav,$payload + 8) -eq 96000 -and [BitConverter]::ToUInt16($wav,$payload + 12) -eq 2 -and
                [BitConverter]::ToUInt16($wav,$payload + 14) -eq 16) '0.17 detent is mono 48 kHz PCM16'
            $fmt = $true
        } elseif ($tag -ceq 'data') {
            Assert-Rule ($fmt -and $frames -eq 0 -and $size -gt 0 -and $size % 2 -eq 0) 'unique aligned PCM sample data'
            $frames = [int]($size / 2)
        }
    }
    Assert-Rule ($fmt -and $frames -ge 1920 -and $frames -le 2304) '0.17 detent is a short 40-48 ms sample'
    Assert-Rule ($sha256 -ieq '5074d8209ad8e954e04ab55f51d6c7d14823249244a4caaac07f7dee9678d0e9') 'frozen 0.17 mechanical detent SHA-256'
    return [pscustomobject]@{member=$entry.FullName; sha256=$sha256.ToLowerInvariant(); sampleRateHz=48000; channels=1; bitsPerSample=16; frames=$frames}
}

function Test-Archive([string]$nativePath, [string]$fullPath) {
    $aapt = Join-Path $tools 'aapt.exe'
    $package = 'studio.imagelab.mobile.publicpreview'
    $manifest = Invoke-Checked $aapt @('dump','badging',$nativePath)
    $identity = [regex]::Match($manifest, "(?m)^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'")
    Assert-Rule ($identity.Success -and $identity.Groups[1].Value -ceq $package -and $identity.Groups[2].Value -eq [string]$ExpectedCode -and $identity.Groups[3].Value -ceq $ExpectedVersion) 'package/version'
    Assert-Rule ($manifest -match "(?m)^launchable-activity: name='studio\.imagelab\.mobile\.StudioActivity'") 'launcher'
    Assert-Rule ($manifest -match "(?m)^native-code: 'arm64-v8a'\s*$") 'ARM64 only'
    Assert-Rule (($manifest -match "sdkVersion:'24'") -and ($manifest -match "targetSdkVersion:'34'")) 'min/target SDK'
    $perms = [regex]::Matches($manifest,"(?m)^uses-permission(?:-sdk-\d+)?: name='([^']+)'") | ForEach-Object { $_.Groups[1].Value }
    $requires = @('android.permission.INTERNET')
    if ($ExpectedCode -ge 11) { $requires += @('android.permission.FOREGROUND_SERVICE','android.permission.FOREGROUND_SERVICE_DATA_SYNC') }
    if ($ExpectedCode -ge 18) { $requires += 'android.permission.WAKE_LOCK' }
    $allowed = $requires + "$package.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"
    $unexpected = @($perms | Where-Object { $_ -notin $allowed })
    $missing = @($requires | Where-Object { $_ -notin $perms })
    Assert-Rule ($unexpected.Count -eq 0 -and $missing.Count -eq 0) "permission list: $perms"
    $tree = Invoke-Checked $aapt @('dump','xmltree',$nativePath,'AndroidManifest.xml')
    Assert-Rule ($tree -match 'android:allowBackup[^\r\n]*0x0\s*$|android:allowBackup[^\r\n]*0x0[\r\n]') 'backup disabled'
    # 0.10 allows user-configured HTTP only through its application-owned gateway.
    # This check verifies the OS capability, not the gateway's per-request enforcement.
    $cleartext = $ExpectedCode -ge 11
    $workService = $null
    if ($cleartext) {
        Assert-Rule ($tree -match 'android:usesCleartextTraffic[^\r\n]*(0xffffffff|true)\s*(\r?\n|$)') 'user-configured HTTP capability'
        $services = @([regex]::Matches($tree,'(?m)^([ \t]*)E: service(?:[ \t][^\r\n]*)?(?:\r?\n\1[ \t]+A:[^\r\n]*)*') |
            Where-Object { $_.Value -match '(?m)^[ \t]+A: android:name[^\r\n]*"studio\.imagelab\.bridge\.StudioWorkService"' })
        Assert-Rule ($services.Count -eq 1) 'one private StudioWorkService manifest node'
        $attrs = $services[0].Value
        Assert-Rule ($attrs -match '(?m)^[ \t]+A: android:exported[^\r\n]*(?:=|\))0x0+\r?$' -and
            $attrs -match '(?m)^[ \t]+A: android:foregroundServiceType[^\r\n]*(?:=|\))0x0*1\r?$') 'private dataSync foreground task service'
        if ($ExpectedCode -ge 18) {
            Assert-Rule ($attrs -match '(?m)^[ \t]+A: android:stopWithTask[^\r\n]*(?:=|\))0x0+\r?$') 'StudioWorkService must not stop when task is removed'
            $workService = [ordered]@{ name='studio.imagelab.bridge.StudioWorkService'; foregroundType='dataSync'; exported=$false; stopWithTask=$false }
        }
    } else {
        Assert-Rule ($tree -match 'android:usesCleartextTraffic[^\r\n]*0x0\s*$|android:usesCleartextTraffic[^\r\n]*0x0[\r\n]') 'cleartext disabled'
    }
    Assert-Rule ($tree -notmatch 'android:debuggable[^\r\n]*(0xffffffff|true)') 'must be non-debuggable'
    Assert-Rule ($tree -match 'android:extractNativeLibs[^\r\n]*(0xffffffff|true)') 'selected ABI must be extracted for SoLoader on translation hosts'
    $res = Invoke-Checked $aapt @('dump','resources',$nativePath)
    foreach ($id in 'assets_ridge','src_ui_art_home','src_ui_art_mark') { Assert-Rule ($res.Contains("drawable/$id")) "drawable/$id" }
    # Assert the compiled application actually references the fourth design, not merely that the PNGs exist.
    foreach ($pair in @(@('icon','studio_launcher'),@('roundIcon','studio_launcher_round'))) {
        $attr, $resource = $pair
        $idPattern = '(?im)(?:spec\s+)?resource\s+(0x[0-9a-f]+)\s+(?:[^\s:]+:)?mipmap/' + $resource + '(?:\s|:)'
        $idFound = [regex]::Match($res,$idPattern)
        Assert-Rule $idFound.Success "compiled mipmap/$resource"
        Assert-Rule ($tree -match ('(?im)android:' + $attr + '\([^)]*\)=@' + $idFound.Groups[1].Value + '(?:\s|$)')) "manifest $attr -> mipmap/$resource"
    }
    foreach ($layer in 'studio_launcher_background','studio_launcher_foreground') { Assert-Rule ($res.Contains("mipmap/$layer")) "selected icon $layer" }
    # Public text examples use actual prompt excerpts. Development-only study plates are not
    # runtime media. A plate here means that a removed Metro resource survived an old build.
    Assert-Rule (-not $res.Contains('drawable/src_library_plates_')) 'orphaned study plates in public package'
    if ($ExpectedCode -ge 8) {
        Assert-Rule ($res.Contains('drawable/src_ui_art_goglow')) 'radial alpha mask for native-driven touch light'
    }
    $signature = Invoke-Checked (Join-Path $tools 'apksigner.bat') @('verify','--verbose','--print-certs',$nativePath)
    Assert-Rule ($signature -match 'Verified using v2 scheme [^\r\n]*: true') 'v2 signing verification'
    $cert = [regex]::Match($signature,'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]{64})').Groups[1].Value
    Assert-Rule ($cert.Length -eq 64 -and $cert -ieq $ExpectedCertificateSha256) 'signing certificate must match the expected upgrade lineage'
    $null = Invoke-Checked (Join-Path $tools 'zipalign.exe') @('-c','-P','16','4',$nativePath)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($fullPath)
    try {
        $entries = @($zip.Entries | ForEach-Object { $_.FullName })
        foreach ($name in 'lib/arm64-v8a/libhermes.so','lib/arm64-v8a/libreactnative.so','lib/arm64-v8a/libgifimage.so','assets/notices/artwork.txt','assets/notices/JS-NOTICES.txt','assets/notices/motion-reference.txt','assets/notices/native-dependencies.txt','assets/notices/native-dependency-licenses.txt') {
            Assert-Rule ($entries -contains $name) $name
        }
        Assert-Rule (@($entries | Where-Object { $_ -match '\.(zip|map|keystore|jks)$' -or ($_ -match '^lib/' -and $_ -notmatch '^lib/arm64-v8a/') }).Count -eq 0) 'built-in archive, map, key file, or other ABI'
        if ($ExpectedCode -ge 8) {
            Assert-Rule (@($entries | Where-Object { $_ -match '(?i)(^|/)(golden[-_]|official[-_]|libflutter\.so$|flutter_assets/)|\.dart$' }).Count -eq 0) 'no reference screenshots, Dart sources, or Flutter runtime in this RN application'
            $r = New-Object IO.StreamReader($zip.GetEntry('assets/notices/artwork.txt').Open())
            try { $notice = $r.ReadToEnd() } finally { $r.Dispose() }
            Assert-Rule ($notice.Contains('ccch1mneyyy/dsh-Go') -and $notice.Contains('v1.5.0')) 'reference credit in packaged notices'
        }
        if ($ExpectedCode -ge 11) {
            Assert-Rule ($res.Contains('drawable/src_ui_resultfeather')) 'task-strip feather alpha mask'
            Assert-Rule ($res.Contains('drawable/src_ui_art_homemention')) 'centered home mention alpha mask' 
        }
        if ($ExpectedCode -ge 10) {
            # Every rendering and the mechanical detent must be in this APK, not just in Metro's source map.
            # AAPT2 shortens ZIP member names (e.g. res/Ms.jpg). Resolve the logical resource
            # through the compiled table and compare the member bytes with the original asset.
            $compiled = Invoke-Checked (Join-Path $tools 'aapt2.exe') @('dump','resources',$nativePath)
            $members = New-Object 'System.Collections.Generic.HashSet[string]'
            function Assert-ResourceBytes([string]$logical, [string]$source, [string]$expectedHash) {
                $pattern = '(?m)^[ \t]*resource 0x[0-9a-fA-F]+ ' + [regex]::Escape($logical) + '[ \t]*\r?\n[ \t]+\([^\r\n)]*\) \(file\) (res/[^\s]+)'
                $matchesInTable = [regex]::Matches($compiled,$pattern)
                Assert-Rule ($matchesInTable.Count -eq 1) "unique compiled resource: $logical"
                $member = $matchesInTable[0].Groups[1].Value
                Assert-Rule ($members.Add($member)) "distinct archive member: $logical"
                $item = $zip.GetEntry($member)
                Assert-Rule ($null -ne $item -and $item.Length -gt 0) "ZIP resource: $logical -> $member"
                $inputStream = $item.Open(); $digest = [Security.Cryptography.SHA256]::Create()
                try { $actual = [BitConverter]::ToString($digest.ComputeHash($inputStream)).Replace('-','') } finally { $digest.Dispose(); $inputStream.Dispose() }
                if (-not $expectedHash) { $expectedHash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash }
                Assert-Rule ($actual -ieq $expectedHash) "resource content: $logical"
                if ($ExpectedCode -ge 18 -and $logical -ceq 'raw/studio_wheel_detent') { return (Assert-MechanicalDetent $item $actual) }
            }
            foreach ($mm in 14,18,24,35,40,50,65,85,100,135,200) { foreach ($band in 'open','soft','middle','deep','closed') {
                Assert-ResourceBytes "drawable/src_assets_lenspreview_window_${mm}_${band}" (Join-Path $PSScriptRoot "../src/assets/lens-preview/window_${mm}_${band}.jpg")
            } }
            $lensFramesMatched = $members.Count
            Assert-Rule ($lensFramesMatched -eq 55) '11 focal lengths x 5 depth bands must be packaged'
            $detentProof = $null
            if ($ExpectedCode -le 12) {
                # The signed 0.9–0.11 archives share this detent; 0.12 uses a new sound.
                Assert-ResourceBytes 'raw/studio_wheel_detent' '' '883d264a744868a30461668f52836ab56cf322af54d8c0cac0a0b0e15bad2888'
            } elseif ($ExpectedCode -lt 18) {
                Assert-ResourceBytes 'raw/studio_wheel_detent' '' '457b023ade811997735152f279dca45e1e39d0a2332bd03919b363befe1dc5ea'
            } else {
                $detentProof = Assert-ResourceBytes 'raw/studio_wheel_detent' (Join-Path $PSScriptRoot '../android/app/src/main/res/raw/studio_wheel_detent.wav')
            }
            $detentMatched = $true
            if ($ExpectedCode -ge 13) {
                # AAPT2 may re-encode PNGs. Match decoded alpha (RN uses these as
                # tintable masks), not compressed bytes or a mere resource name.
                Add-Type -AssemblyName System.Drawing
                $heartMasksMatched = 0
                $heartDir = Join-Path $PSScriptRoot '../src/library'
                # Row-major alpha bytes from the signed 0.16 asset lineage. For
                # historical builds require their outline; selected fill stays unchanged.
                $legacyAlpha = @{
                    outline=@('50ab49a7652df38f52502b98ae40177ac9fa3f0fdad242dee6086c57350eba11','86758879720ec594c801149e2228960cc45f6c46a59a8b809dc64f5af340ca7a','5a51720933d9f9acc88d659b42580dd191baa0b88c7194caee501c2b1ce5bdf4','4496a84f0ffa5a6e2cd9f4c89bd116aaf67094740b285c085e8e0a7e7f8c12a1');
                    edge=@('1ca94b52fc4c4d78189db9e48c99c4cf3a1767c4eca2028a35625f11fcddb4ea','563d0673e3775e8dd1ada9acd782ddcdf78adc93b36f811403e5eb53b60021f7','1b687d0bc0c9362e22b03fa6f0d6fe5b6643d778eea81c78039f68e75a3a4979','156c128b3a59a39ea05288cfd5690fc25deb5cdb8f126ade78157685a8db3256');
                    fill=@('74594befcb5bcd3275b3b9de51ff8952abd3e5d7aa907789ea4bd8e4a2567ecb','513931cdfa437e8631f776c14ca813c366e3b854feb010443070ff58adfb897e','b192f97b7dc2f7769d6daed06344325ff6f4cb067c864166c5939f5c76a26aa4','8cc8ddec3563cc68d9f49b8e31a935aa31fd0ca3d229372c0c914f612b54c192')
                }
                $heartAlphaProof = [ordered]@{}
                foreach ($kind in 'outline','edge','fill') {
                    $logical = "drawable/src_library_heart$kind"
                    $header = [regex]::Match($compiled, ('(?m)^[ \t]*resource 0x[0-9a-fA-F]+ ' + [regex]::Escape($logical) + '[ \t]*\r?$((?:\n[ \t]+\([^\r\n]+\)[^\r\n]*\r?)*)'))
                    $rows = [regex]::Matches($header.Groups[1].Value, '(?m)^\s*\(([^)]+)\) \(file\) (res/\S+)')
                    Assert-Rule ($header.Success -and $rows.Count -eq 4) "four compiled densities: $logical"
                    $densityNames = @('mdpi','xhdpi','xxhdpi','xxxhdpi')
                    for ($density = 1; $density -le 4; $density++) {
                        $row = @($rows | Where-Object { $_.Groups[1].Value -ceq $densityNames[$density - 1] })
                        Assert-Rule ($row.Count -eq 1) "unique density ${density}x: $logical"
                        $member = $row[0].Groups[2].Value
                        Assert-Rule ($members.Add($member)) "distinct archive member: $logical/${density}x"
                        $item = $zip.GetEntry($member)
                        Assert-Rule ($null -ne $item -and $item.Length -gt 0) "ZIP heart mask: $logical -> $member"
                        $suffix = if ($density -gt 1) { "@${density}x" } else { '' }
                        $maskPath = (Resolve-Path -LiteralPath (Join-Path $heartDir "heart-$kind$suffix.png")).Path
                        $inputStream = $item.Open()
                        $png = New-Object IO.MemoryStream
                        try {
                            $inputStream.CopyTo($png); $png.Position = 0
                            $actualMask = [Drawing.Bitmap]::new($png)
                            try {
                                $sourceMask = if ($ExpectedCode -ge 18) { [Drawing.Bitmap]::new($maskPath) } else { $null }
                                try {
                                    $size = 24 * $density
                                    Assert-Rule ($actualMask.Width -eq $size -and $actualMask.Height -eq $size -and
                                        ($null -eq $sourceMask -or ($sourceMask.Width -eq $size -and $sourceMask.Height -eq $size))) "24-unit heart mask: $logical/${density}x"
                                    $width = 0.0; $alphaBytes = [byte[]]::new($size * $size)
                                    $sampleY = [int][Math]::Floor(8.5 * $density)
                                    for ($y = 0; $y -lt $size; $y++) { for ($x = 0; $x -lt $size; $x++) {
                                        $alpha = $actualMask.GetPixel($x,$y).A
                                        $alphaBytes[$y * $size + $x] = $alpha
                                        if ($null -ne $sourceMask -and $alpha -ne $sourceMask.GetPixel($x,$y).A) { throw "APK check failed: heart alpha mismatch at ${x},${y}: $logical/${density}x" }
                                        if ($y -eq $sampleY -and $x -lt 5 * $density) { $width += $alpha / 255.0 }
                                    } }
                                    $hasher = [Security.Cryptography.SHA256]::Create()
                                    try { $alphaHash = [BitConverter]::ToString($hasher.ComputeHash($alphaBytes)).Replace('-','').ToLowerInvariant() }
                                    finally { $hasher.Dispose() }
                                    if ($ExpectedCode -lt 18 -or $kind -eq 'fill') {
                                        Assert-Rule ($alphaHash -ceq $legacyAlpha[$kind][$density - 1]) "unchanged historical heart alpha: $logical/${density}x"
                                    }
                                    $heartAlphaProof["$kind/${density}x"] = $alphaHash
                                    if ($kind -ne 'fill') {
                                        $stroke = if ($kind -eq 'edge') { 2 } else { 1 }
                                        $tolerance = if ($ExpectedCode -ge 18) { $stroke /= 2; 0.10 } else { 0.15 }
                                        Assert-Rule ([Math]::Abs($width / $density - $stroke) -le $tolerance) "thin $kind stroke: $logical/${density}x"
                                    }
                                } finally { if ($null -ne $sourceMask) { $sourceMask.Dispose() } }
                            } finally { $actualMask.Dispose() }
                        } finally { $png.Dispose(); $inputStream.Dispose() }
                        $heartMasksMatched++
                    }
                }
                Assert-Rule ($heartMasksMatched -eq 12) 'all twelve density-specific Heart masks'
            }
        }
        $entry = $zip.GetEntry('assets/index.android.bundle')
        Assert-Rule ($null -ne $entry -and $entry.Length -gt 100000) 'no production bundle'
        $s = $entry.Open()
        try { $reader = New-Object System.IO.BinaryReader($s); $magic = ([BitConverter]::ToString($reader.ReadBytes(8))).Replace('-','').ToLowerInvariant() } finally { $s.Dispose() }
        Assert-Rule ($magic -eq 'c61fbc03c103191f') 'not Hermes bytecode'
        # Version 0.7: inspecting the archive (not the intermediate file) catches
        # a stale Metro module or a stale Android merge despite green source tests.
        if ($ExpectedCode -eq 8) {
            $hbc = $entry.Open(); $mem = New-Object IO.MemoryStream
            try {
                $hbc.CopyTo($mem); $strings = [Text.Encoding]::ASCII.GetString($mem.ToArray())
                foreach ($marker in 'options-ratio','options-size','home-landscape-tools','options-apply') {
                    Assert-Rule ($strings.Contains($marker)) "missing 0.7 interaction in shipped Hermes bytecode: $marker"
                }
            } finally { $mem.Dispose(); $hbc.Dispose() }
        }
        if ($ExpectedCode -ge 9) {
            $hbc = $entry.Open(); $mem = New-Object IO.MemoryStream
            try {
                if ($ExpectedCode -lt 13) { $hbc.CopyTo($mem); $strings = [Text.Encoding]::ASCII.GetString($mem.ToArray()) }
                $markers = @('home-options','home-mention-suggestions','output-sheet','output-apply','lens-wheels','lens-apply','results-task-strip','results-task-feather','generateQueued')
                $retired = @('home-parameter-rail','home-landscape-tools')
                if ($ExpectedCode -le 10) { $markers += @('home-gesture-region','results-resume-queue') }
                if ($ExpectedCode -eq 9) { $markers += 'home-swipe-hint' }
                if ($ExpectedCode -ge 10) {
                    $markers += @('home-dock-summary','lens-preview-slot','lens-controls','lens-pinned-wheels','favorite-burst-')
                    $retired += @('home-swipe-hint','lens-source-preview')
                }
                if ($ExpectedCode -eq 10) { $markers += 'home-side-actions' }
                if ($ExpectedCode -ge 11) {
                    $markers += @('home-mention-glyph','results-works-scroll','results-work-','results-search-float','results-search-count',
                        'viewer-zoom','zoom-photo-touch','inspiration-filters','inspiration-detail-photos','inspiration-photo-viewer',
                        'library-filters','library-detail-photos','library-photo-viewer','settings-base-url','settings-path','settings-key','settings-save',
                        'pending-sheet','pending-retrieve','retrieveJob','forgetJob')
                    $retired += @('home-side-actions','home-side-dismiss','results-latest','results-history-row-')
                }
                if ($ExpectedCode -eq 11) { $markers += @('home-channel','home-inspiration','home-drawer-') }
                if ($ExpectedCode -ge 12) {
                    $markers += @('home-channel-list','home-mention','studioImeVisibility','results-task-scroll','results-task-veil')
                    $retired += 'home-drawer-'
                    Assert-Rule ($res.Contains('drawable/src_library_heartedge')) 'photograph-safe edge for standard Heart'
                }
                if ($ExpectedCode -eq 12) {
                    $markers += @('home-pager-track','home-gesture-region','home-side-gesture-','showInspiration','showChannels')
                }
                if ($ExpectedCode -ge 13) {
                    $markers += @('home-channel','home-inspiration','home-channel-sheet','home-inspiration-sheet','home-submit-actions',
                        'settings-wheel-sound','wheelSoundEnabled','go-sheet-host-overlay','go-sheet-backdrop',
                        'app-dialog','app-dialog-title','app-dialog-message','app-dialog-confirm','app-dialog-cancel',
                        'AppDialog','useAppDialog','ChannelPage','InspirationPage','GoSheetHost')
                    $retired += @('HomePager','home-pager','home-pager-track','home-gesture-region','showInspiration','showChannels',
                        'home-page-','home-side-gesture-','home-side-return-')
                    if ($ExpectedCode -eq 14) { $markers += @('creation-pager','creation-pager-track') }
                    if ($ExpectedCode -ge 15) {
                        Assert-Rule (@($entries | Where-Object { $_ -ceq 'assets/index.android.bundle' }).Count -eq 1) 'unique production Hermes ZIP member'
                        $retired += @('CreationPager','CreationSide','creation-pager','creation-pager-track','creation-pane-')
                        $bundleProof = Assert-PackagedHermes $entry
                        # Hermes string-table presence is supplemental; the matching Metro executable
                        # gate above verifies event handlers, mounts and effective props.
                        $markers += @('library-shelf-scroll','results-work-menu','results-selection-delete','settings-profile-section')
                    }
                    if ($ExpectedCode -ge 16) {
                        $markers += @('home-commands','home-command-sheet','command-toggle-prompt','command-new-style','command-style-name',
                            'command-save-style','command-apply','pending-regenerate','pending-cause-reason','pending-refresh')
                    }
                    $table = Get-HermesStrings $entry
                    foreach ($marker in $markers) {
                        Assert-Rule ($table.Contains($marker)) "missing exact interaction in shipped Hermes bytecode: $marker"
                    }
                    $retiredPrefixes = @($retired | Where-Object { $_.EndsWith('-') })
                    foreach ($old in $table) {
                        if ($old -cin $retired -or @($retiredPrefixes | Where-Object { $old.StartsWith($_,[StringComparison]::Ordinal) }).Count) {
                            throw "APK check failed: obsolete entry point in Hermes: $old"
                        }
                    }
                    $hermesMarkersMatched = $markers.Count
                } else {
                    foreach ($marker in $markers) { Assert-Rule ($strings.Contains($marker)) "missing interaction in shipped Hermes bytecode: $marker" }
                    foreach ($old in $retired) { Assert-Rule (-not $strings.Contains($old)) "obsolete entry point in Hermes: $old" }
                }
            } finally { $mem.Dispose(); $hbc.Dispose() }
            Assert-Rule ($entries -contains 'assets/notices/lucide-heart.txt') 'license for the packaged Heart icon'
            foreach ($heart in 'heartoutline','heartfill') { Assert-Rule ($res.Contains($heart)) "missing favorite artwork: $heart" }
        }
        $bytes = $entry.Length
    } finally { $zip.Dispose() }
    [pscustomobject]@{
        package=$identity.Groups[1].Value; version=$identity.Groups[3].Value; versionCode=[int]$identity.Groups[2].Value; apkBytes=(Get-Item -LiteralPath $fullPath).Length;
        sha256=(Get-FileHash -LiteralPath $fullPath -Algorithm SHA256).Hash.ToLowerInvariant();
        certificateSha256=$cert; minSdk=24; targetSdk=34; abi='arm64-v8a';
        v2SignatureVerified=$true; zipAlignmentChecked=$true; hermesBytes=$bytes; hermesHeader=$magic;
        permissions=@($perms); cleartext=$cleartext; debuggable=$false; backup=$false; workService=$workService;
        lensFrameDigestsMatched=$lensFramesMatched; detentDigestMatched=$detentMatched;
        heartMasksMatched=$heartMasksMatched; hermesMarkersMatched=$hermesMarkersMatched; hermesSha256=$bundleProof.sha256;
        metroJsSha256=$bundleProof.jsSha256; metroSourceMapSha256=$bundleProof.mapSha256;
        sourceModulesMatched=$bundleProof.checks.sourceModules; executableInteractionChecks=$bundleProof.checks.interactionMarkers;
        preview16Checks=$bundleProof.checks.preview16Checks; preview17Checks=$bundleProof.checks.preview17Checks;
        mechanicalDetent=$detentProof; heartAlphaSha256=$heartAlphaProof
    }
}

# Windows aapt.exe may narrow non-ASCII file names before opening them.
# Give the SDK an ASCII relative name; never rename or modify the user's APK.
if ($Apk -match '[^\x00-\x7F]') {
    $dir = Join-Path ([IO.Path]::GetTempPath()) ('studio-apk-check-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $dir
    $copy = Join-Path $dir 'candidate.apk'
    try {
        [IO.File]::Copy($Apk, $copy, $false)
        Push-Location -LiteralPath $dir
        try { $record = Test-Archive 'candidate.apk' $copy } finally { Pop-Location }
        Assert-Rule ($record.sha256 -eq (Get-FileHash -LiteralPath $Apk -Algorithm SHA256).Hash) 'source and staged APK must be byte-identical'
    } finally {
        if ([IO.File]::Exists($copy)) { [IO.File]::Delete($copy) }
        [IO.Directory]::Delete($dir, $false)
    }
} else { $record = Test-Archive $Apk $Apk }
$record | ConvertTo-Json
