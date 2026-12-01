# Exercise the exact APK-member check without a Gradle build or a signed test APK.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$verifierRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../tools')).Path
$verify = Join-Path $verifierRoot 'verify-preview.ps1'
$tokens = $null; $parseErrors = $null
$script = [Management.Automation.Language.Parser]::ParseFile((Resolve-Path -LiteralPath $verify).Path,[ref]$tokens,[ref]$parseErrors)
if ($parseErrors) { throw ($parseErrors -join "`n") }
foreach ($name in 'Assert-Rule','Assert-PackagedHermes') {
    $definition = $script.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name },$false)
    if (-not $definition) { throw "Missing verifier function $name" }
    . ([ScriptBlock]::Create($definition.Extent.Text))
}
# The source checker has its own real Metro/fixture tests. Here the stub records
# that an accepted package reaches it with the actual supplied JS and map.
$script:checks = 0
function Invoke-Checked($program,[string[]]$cli) {
    if ($program -cne 'node' -or $cli[0] -notmatch 'verify-bundle-sources\.cjs$' -or
        $cli[2] -cne $MetroBundle -or $cli[3] -cne $MetroMap) { throw 'wrong source checker arguments' }
    $script:checks++
}
function Assert-Rejected([scriptblock]$action,[string]$wanted) {
    try { $null = & $action } catch {
        if ($_.Exception.Message.Contains($wanted)) { return }
        throw
    }
    throw "Expected rejection: $wanted"
}
$stage = Join-Path ([IO.Path]::GetTempPath()) ('studio-hermes-test-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $stage
try {
    $MetroBundle = Join-Path $stage 'metro.js'
    $MetroMap = Join-Path $stage 'metro.map'
    $BuiltHermes = Join-Path $stage 'built.hbc'
    $archivePath = Join-Path $stage 'test.zip'
    [IO.File]::WriteAllText($MetroBundle,'current Metro JS')
    [IO.File]::WriteAllText($MetroMap,'stub map')
    $digest = [Security.Cryptography.SHA1]::Create()
    try { $sourceHash = $digest.ComputeHash([IO.File]::ReadAllBytes($MetroBundle)) } finally { $digest.Dispose() }
    # This unit test supplies the already-checked HBC header and tests provenance,
    # not the actual bytecode decoder, SDK manifest checks, or signature checks.
    [byte[]]$hbc = @(0xc6,0x1f,0xbc,0x03,0xc1,0x03,0x19,0x1f,0x60,0,0,0) + $sourceHash + @(1,2,3,4)
    [IO.File]::WriteAllBytes($BuiltHermes,$hbc)
    $archive = [IO.Compression.ZipFile]::Open($archivePath,[IO.Compression.ZipArchiveMode]::Create)
    try { $member = $archive.CreateEntry('assets/index.android.bundle'); $stream = $member.Open(); try { $stream.Write($hbc,0,$hbc.Length) } finally { $stream.Dispose() } }
    finally { $archive.Dispose() }
    $archive = [IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        $member = $archive.GetEntry('assets/index.android.bundle')
        $expected = (Get-FileHash -LiteralPath $BuiltHermes -Algorithm SHA256).Hash.ToLowerInvariant()
        if ((Assert-PackagedHermes $member) -cne $expected -or $script:checks -ne 1) { throw 'did not accept matching ZIP member, bytes, and Metro source' }
        [IO.File]::WriteAllText($MetroBundle,'edited after HBC was generated')
        Assert-Rejected { Assert-PackagedHermes $member } 'APK Hermes source hash differs from retained Metro JS'
        [IO.File]::WriteAllText($MetroBundle,'current Metro JS')
        $hbc[35] = 42 # Same length, same source hash, different executable bytes.
        [IO.File]::WriteAllBytes($BuiltHermes,$hbc)
        Assert-Rejected { Assert-PackagedHermes $member } 'APK Hermes bytes differ from retained build output'
        if ($script:checks -ne 1) { throw 'mismatched bytecode reached the Metro checker' }
    } finally { $archive.Dispose() }
    'Passed APK member provenance: matched, stale source rejected, same-length different bytes rejected.'
} finally { [IO.Directory]::Delete($stage,$true) }
