<#
.SYNOPSIS
Builds a signed release APK of CoraFlow on this Windows laptop, in one command.

.DESCRIPTION
Runs, in order: the checks below, `node scripts\gen-modules.mjs`, `npx expo prebuild --platform android --clean
--no-install`, `gradlew.bat assembleRelease`. Then it checks the APK, copies it to dist\CoraFlow-<version>-<versionCode>.apk
and prints its SHA-256 and `apksigner verify --print-certs`.

What the caller sets in the PowerShell session first (docs/runbooks/android-release.md, "Local release APK"):

  GOOGLE_SERVICES_JSON                                      path of the Firebase google-services.json (it must hold a client
                                                            for com.coracoramaldives.coraflow)
  ORG_GRADLE_PROJECT_android.injected.signing.store.file    the upload keystore
  ORG_GRADLE_PROJECT_android.injected.signing.store.password
  ORG_GRADLE_PROJECT_android.injected.signing.key.alias
  ORG_GRADLE_PROJECT_android.injected.signing.key.password
  ANDROID_VERSION_CODE                                      optional, 4 or more (app.config.ts defaults to 4)

What the script sets for itself, for this run only (the old values are put back when it ends): JAVA_HOME (the JDK that
ships with Android Studio, because the JDK on PATH is too new for this Gradle), ANDROID_HOME (and ANDROID_SDK_ROOT) as
%LOCALAPPDATA%\Android\Sdk, and CI=1 during the prebuild so that Expo never waits for a keypress.

It refuses to start when any signing variable is missing or the keystore cannot be opened, and it never uses the debug
key: after the build it compares the APK's signing certificate with the upload keystore's and hands over nothing when
they differ. It never prints, stores or writes the signing values: the passwords are only handed to Gradle and keytool
through environment variables.

It also refuses an APK that would have two push owners: the merged manifest must have no React Native Firebase messaging
service, expo-notifications' service must be the one that Android picks for MESSAGING_EVENT, and POST_NOTIFICATIONS
must be there.

.PARAMETER CheckOnly
Runs every check (platform, signing variables, keystore, JDK, SDK, Firebase file, tools) and stops. Nothing is built.

.PARAMETER Architectures
Optional comma-separated list of CPU types to build, for a faster and smaller test APK, for example arm64-v8a.
Without it the project default is built (all four).

.EXAMPLE
.\scripts\build-android-apk.ps1 -CheckOnly

.EXAMPLE
.\scripts\build-android-apk.ps1
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [string]$Architectures = '',
    # Above 0: at most this many Gradle workers (fewer C++ compilers at once, for a laptop short of memory).
    [int]$MaxWorkers = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$AndroidPackage = 'com.coracoramaldives.coraflow'
$StudioJbr = 'C:\Program Files\Android\Android Studio\jbr'
$MessagingEvent = 'com.google.firebase.MESSAGING_EVENT'
$RnfbService = 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService'
$ExpoService = 'expo.modules.notifications.service.ExpoFirebaseMessagingService'
$PostNotifications = 'android.permission.POST_NOTIFICATIONS'

# Gradle turns ORG_GRADLE_PROJECT_<name> variables into project properties, and the Android Gradle plugin signs the
# build with the android.injected.signing.* ones. Only the names are written here, never a value.
$SigningPrefix = 'ORG_GRADLE_PROJECT_android.injected.signing.'
$SigningNames = @(
    "${SigningPrefix}store.file",
    "${SigningPrefix}store.password",
    "${SigningPrefix}key.alias",
    "${SigningPrefix}key.password"
)

# ---------------------------------------------------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------------------------------------------------

function Write-Step([string]$Text) {
    Write-Host ''
    Write-Host "== $Text" -ForegroundColor Cyan
}

function Write-Ok([string]$Text) {
    Write-Host "   ok  $Text"
}

function Get-EnvValue([string]$Name) {
    return [Environment]::GetEnvironmentVariable($Name, 'Process')
}

function Test-EnvSet([string]$Name) {
    return -not [string]::IsNullOrWhiteSpace((Get-EnvValue $Name))
}

# Variables this run changes, with their old values, so that the caller's session is left as it was found.
$SavedEnv = @{}

function Use-Env([string]$Name, [string]$Value) {
    if (-not $SavedEnv.ContainsKey($Name)) { $SavedEnv[$Name] = Get-EnvValue $Name }
    [Environment]::SetEnvironmentVariable($Name, $Value, 'Process')
}

function Reset-Env([string]$Name) {
    if ($SavedEnv.ContainsKey($Name)) {
        [Environment]::SetEnvironmentVariable($Name, $SavedEnv[$Name], 'Process')
        $SavedEnv.Remove($Name)
    }
}

function Restore-AllEnv {
    foreach ($name in @($SavedEnv.Keys)) { Reset-Env $name }
}

# Runs a tool and returns its exit code and output lines. stderr is folded in, and a program that writes to stderr is not
# an error by itself (Windows PowerShell 5.1 would otherwise stop at the first line).
function Invoke-Tool([string]$Exe, [string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $lines = @(& $Exe @Arguments 2>&1 | ForEach-Object { $_.ToString() })
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previous
    }
    return [pscustomobject]@{ ExitCode = $code; Lines = $lines }
}

# Runs a long step with its output on the screen. Throws when the exit code is not 0.
function Invoke-Streaming([string]$Label, [string]$Exe, [string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Exe @Arguments
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previous
    }
    if ($code -ne 0) { throw "$Label failed (exit code $code). The output above says why." }
}

# ---------------------------------------------------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------------------------------------------------

function Assert-SigningVariables {
    $missing = @($SigningNames | Where-Object { -not (Test-EnvSet $_) })
    if ($missing.Count -gt 0) {
        $list = ($missing | ForEach-Object { "  $_" }) -join "`n"
        throw ("The signing variables are not all set, so nothing is built (the debug key is never used). Missing or empty:`n$list`n" +
            "Set them in this PowerShell session first: docs/runbooks/android-release.md, section 'Local release APK'.")
    }
    # A relative store.file means relative to the folder the caller ran the script from. keytool runs from the repo root
    # and Gradle from android\, so the path is made absolute and set for this run only (the caller's value is put back
    # at the end). Both then open the same file that was checked here.
    $storeFile = Get-EnvValue "${SigningPrefix}store.file"
    if (-not [System.IO.Path]::IsPathRooted($storeFile)) { $storeFile = Join-Path $CallerLocation $storeFile }
    if (-not (Test-Path -LiteralPath $storeFile -PathType Leaf)) {
        throw 'The signing store.file variable does not point to an existing file.'
    }
    $storeFile = (Resolve-Path -LiteralPath $storeFile).ProviderPath
    Use-Env "${SigningPrefix}store.file" $storeFile
    $keyAlias = Get-EnvValue "${SigningPrefix}key.alias"
    if ((Split-Path -Leaf $storeFile) -ieq 'debug.keystore' -or $keyAlias -ieq 'androiddebugkey') {
        throw 'That is the Android debug keystore. A release APK is signed with the upload keystore only.'
    }
    Write-Ok 'the four signing variables are set and the keystore file exists'
}

# Opens the upload keystore with keytool, so a wrong store password or alias fails now and not after twenty minutes of
# building. Only those two are proven here: keytool -list never reads the key password, so a wrong key.password (a JKS
# store whose key has its own password) is found only when Gradle signs, at the end of the build.
# The store password reaches keytool by the NAME of its variable (-storepass:env), so it is on no command line.
# Returns the SHA-256 of the key's certificate (lower-case hex, no colons): the build must be signed with exactly this.
function Get-KeystoreDigest([string]$Keytool) {
    $result = Invoke-Tool $Keytool @(
        '-list',
        '-keystore', (Get-EnvValue "${SigningPrefix}store.file"),
        '-alias', (Get-EnvValue "${SigningPrefix}key.alias"),
        '-storepass:env', "${SigningPrefix}store.password"
    )
    $text = $result.Lines -join "`n"
    if ($result.ExitCode -ne 0) {
        $reason = @($result.Lines | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1)
        $detail = ''
        if ($reason.Count -gt 0) { $detail = " keytool said: $($reason[0].Trim())" }
        throw "keytool could not open the upload keystore with that alias and store password.$detail"
    }
    if ($text -notmatch 'PrivateKeyEntry') {
        throw 'The alias in the signing variables is not a private key entry of the keystore.'
    }
    if ($text -notmatch 'SHA-?256\)?:\s*((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})') {
        throw 'keytool did not print a SHA-256 fingerprint for that alias.'
    }
    return ($Matches[1] -replace ':', '').ToLowerInvariant()
}

function Get-ClientPackage($Client) {
    try { return [string]$Client.client_info.android_client_info.package_name } catch { return '' }
}

function Assert-FirebaseFile {
    $path = Get-EnvValue 'GOOGLE_SERVICES_JSON'
    if ([string]::IsNullOrWhiteSpace($path)) {
        throw ('GOOGLE_SERVICES_JSON is not set. Point it at the Firebase google-services.json (docs/runbooks/android-release.md names ' +
            'the file on the share, which holds both package names). Without it the build has no push.')
    }
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw 'GOOGLE_SERVICES_JSON does not point to an existing file.'
    }
    $full = (Resolve-Path -LiteralPath $path).ProviderPath
    try {
        $json = Get-Content -LiteralPath $full -Raw | ConvertFrom-Json
    }
    catch {
        throw 'GOOGLE_SERVICES_JSON is not valid JSON.'
    }
    $clients = @()
    try { $clients = @($json.client) } catch { $clients = @() }
    $match = @($clients | Where-Object { (Get-ClientPackage $_) -eq $AndroidPackage })
    if ($match.Count -eq 0) {
        throw "GOOGLE_SERVICES_JSON has no client for the package $AndroidPackage. Use the file that holds both package names."
    }
    # app.config.ts reads this variable. An absolute path means the prebuild finds it from any folder.
    Use-Env 'GOOGLE_SERVICES_JSON' $full
    Write-Ok "the Firebase file has a client for $AndroidPackage"
}

function Assert-VersionCode {
    $code = Get-EnvValue 'ANDROID_VERSION_CODE'
    if ([string]::IsNullOrWhiteSpace($code)) {
        Write-Ok 'ANDROID_VERSION_CODE is not set: app.config.ts uses its default (4)'
        return
    }
    # No leading zero: app.config.ts turns '07' into 7, and the APK check below compares the text it was given.
    if ($code -notmatch '^[1-9]\d{0,8}$' -or [int]$code -lt 4) {
        throw 'ANDROID_VERSION_CODE must be a whole number of 4 or more, without a leading zero (the store app''s last version code is 3).'
    }
    Write-Ok "ANDROID_VERSION_CODE is $code"
}

function Find-BuildTools([string]$Sdk) {
    $dir = Join-Path $Sdk 'build-tools'
    if (-not (Test-Path -LiteralPath $dir)) { throw "No build-tools folder in the Android SDK ($dir). Install Android SDK Build-Tools from Android Studio." }
    $versions = @(Get-ChildItem -LiteralPath $dir -Directory |
            Where-Object { $_.Name -match '^\d+\.\d+(\.\d+)*$' } |
            Sort-Object { [version]$_.Name } -Descending)
    foreach ($candidate in $versions) {
        if ((Test-Path -LiteralPath (Join-Path $candidate.FullName 'apksigner.bat')) -and
            (Test-Path -LiteralPath (Join-Path $candidate.FullName 'aapt2.exe'))) {
            return $candidate.FullName
        }
    }
    throw "No build-tools version in $dir has both apksigner and aapt2."
}

function Write-LongPathWarning {
    try {
        $value = (Get-ItemProperty -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled).LongPathsEnabled
        if ($value -ne 1) {
            Write-Warning 'Windows long paths are off. If CMake or Ninja stops with a "path too long" error, enable LongPathsEnabled and build again.'
        }
    }
    catch {
        # The setting could not be read: stay quiet, the build will say if paths are a problem.
    }
}

# ---------------------------------------------------------------------------------------------------------------------
# Reading the finished APK
# ---------------------------------------------------------------------------------------------------------------------

# Turns `aapt2 dump xmltree` output into a flat list of elements with their attributes and their parent. The dump nests
# by indentation: an attribute line belongs to the element line just above it, and an element belongs to the nearest
# element above it that is indented less.
function ConvertFrom-XmlTree([string[]]$Lines) {
    $elements = New-Object System.Collections.ArrayList
    $stack = New-Object System.Collections.ArrayList
    foreach ($line in $Lines) {
        if ($line -match '^(\s*)E: (\S+)') {
            $indent = $Matches[1].Length
            while ($stack.Count -gt 0 -and $stack[$stack.Count - 1].Indent -ge $indent) { $stack.RemoveAt($stack.Count - 1) }
            $parent = $null
            if ($stack.Count -gt 0) { $parent = $stack[$stack.Count - 1] }
            $element = [pscustomobject]@{ Kind = $Matches[2]; Indent = $indent; Attrs = @{}; Parent = $parent }
            [void]$elements.Add($element)
            [void]$stack.Add($element)
        }
        elseif ($line -match '^\s*A: (?:[^=\s(]*:)?([A-Za-z_\-]+)(?:\(0x[0-9a-fA-F]+\))?=(.*)$') {
            if ($stack.Count -eq 0) { continue }
            $key = $Matches[1]
            $raw = $Matches[2].Trim()
            if ($raw -match '^"([^"]*)"') { $value = $Matches[1] } else { $value = ($raw -split '\s+')[0] }
            $stack[$stack.Count - 1].Attrs[$key] = $value
        }
    }
    return $elements.ToArray()
}

# The services that handle MESSAGING_EVENT, in the order Android prefers them (highest intent-filter priority first).
function Get-MessagingEventServices($Elements) {
    $found = New-Object System.Collections.ArrayList
    $order = 0
    foreach ($element in $Elements) {
        if ($element.Kind -ne 'action' -or -not $element.Attrs.ContainsKey('name') -or $element.Attrs['name'] -ne $MessagingEvent) { continue }
        $filter = $element.Parent
        if ($null -eq $filter -or $filter.Kind -ne 'intent-filter') { continue }
        $service = $filter.Parent
        if ($null -eq $service -or $service.Kind -ne 'service' -or -not $service.Attrs.ContainsKey('name')) { continue }
        $priority = 0
        if ($filter.Attrs.ContainsKey('priority')) {
            $parsed = 0
            if ([int]::TryParse($filter.Attrs['priority'], [ref]$parsed)) { $priority = $parsed }
        }
        $order += 1
        [void]$found.Add([pscustomobject]@{ Name = $service.Attrs['name']; Priority = $priority; Order = $order })
    }
    return $found.ToArray() | Sort-Object @{ Expression = 'Priority'; Descending = $true }, 'Order'
}

# The one push owner rule, read from the finished APK: React Native Firebase's messaging service is gone, the service Android
# picks for MESSAGING_EVENT is expo-notifications', and the notification permission is declared.
function Assert-PushOwner([string]$Aapt2, [string]$Apk) {
    $dump = Invoke-Tool $Aapt2 @('dump', 'xmltree', '--file', 'AndroidManifest.xml', $Apk)
    if ($dump.ExitCode -ne 0) { throw 'aapt2 could not read the manifest of the APK.' }
    $elements = @(ConvertFrom-XmlTree $dump.Lines)
    $services = @(Get-MessagingEventServices $elements)
    $listing = ($services | ForEach-Object { "$($_.Name) (priority $($_.Priority))" }) -join '; '
    Write-Host "   MESSAGING_EVENT services, in the order Android picks them: $listing"

    $declared = @($elements | Where-Object { $_.Kind -eq 'service' -and $_.Attrs.ContainsKey('name') } | ForEach-Object { $_.Attrs['name'] })
    if ($declared -contains $RnfbService) {
        throw "The APK still declares $RnfbService. Two libraries would compete for push messages: the tools:node=remove entry did not take effect."
    }
    if ($services.Count -eq 0 -or $services[0].Name -ne $ExpoService) {
        throw "The service Android picks for MESSAGING_EVENT is not $ExpoService, so push messages would not reach expo-notifications."
    }
    $permissions = @($elements | Where-Object { $_.Kind -eq 'uses-permission' -and $_.Attrs.ContainsKey('name') } | ForEach-Object { $_.Attrs['name'] })
    if ($permissions -notcontains $PostNotifications) {
        throw "The APK does not request $PostNotifications, so Android 13 and later would never ask to show notifications."
    }
    Write-Ok 'one push owner (expo-notifications) and the notification permission are in the manifest'
}

# Read straight after the prebuild, so a missing plugin shows up before twenty minutes of Gradle: the generated manifest must
# carry the removal marker for React Native Firebase's messaging service and the notification permission.
function Assert-PrebuildManifest([string]$AndroidDir) {
    $file = Join-Path $AndroidDir 'app\src\main\AndroidManifest.xml'
    if (-not (Test-Path -LiteralPath $file)) { throw "The prebuild did not write $file." }
    $xml = Get-Content -LiteralPath $file -Raw
    if ($xml -notmatch ('android:name="' + [regex]::Escape($RnfbService) + '"\s+tools:node="remove"')) {
        throw "The prebuilt manifest has no tools:node=remove entry for $RnfbService. Is plugins/with-android-push-owner.js listed in app.config.ts?"
    }
    if ($xml -notmatch ('android:name="' + [regex]::Escape($PostNotifications) + '"')) {
        throw "The prebuilt manifest does not request $PostNotifications."
    }
    Write-Ok 'the prebuilt manifest removes the React Native Firebase messaging service and requests the notification permission'
}

function Get-ApkIdentity([string]$Aapt2, [string]$Apk) {
    $badging = Invoke-Tool $Aapt2 @('dump', 'badging', $Apk)
    if ($badging.ExitCode -ne 0) { throw 'aapt2 could not read the APK.' }
    $first = @($badging.Lines | Where-Object { $_ -like 'package:*' } | Select-Object -First 1)
    if ($first.Count -eq 0 -or $first[0] -notmatch "name='([^']+)'\s+versionCode='(\d+)'\s+versionName='([^']*)'") {
        throw 'aapt2 did not report the package, version code and version name of the APK.'
    }
    return [pscustomobject]@{ Package = $Matches[1]; VersionCode = $Matches[2]; VersionName = $Matches[3] }
}

function ConvertTo-Base64Url([string]$Hex) {
    $bytes = New-Object byte[] ($Hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($Hex.Substring(2 * $i, 2), 16) }
    return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# ---------------------------------------------------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------------------------------------------------

# Where the caller stood, for a relative keystore path (see Assert-SigningVariables).
$CallerLocation = $ExecutionContext.SessionState.Path.CurrentFileSystemLocation.ProviderPath

Push-Location -LiteralPath $RepoRoot
try {
    Write-Step '1. Checks'

    if ($env:OS -ne 'Windows_NT') { throw 'This script is for the Windows laptop. Run it from PowerShell on Windows.' }

    if ($Architectures -ne '' -and $Architectures -notmatch '^(armeabi-v7a|arm64-v8a|x86|x86_64)(,(armeabi-v7a|arm64-v8a|x86|x86_64))*$') {
        throw '-Architectures must be a comma-separated list of armeabi-v7a, arm64-v8a, x86 and x86_64.'
    }

    Assert-SigningVariables

    $javaExe = Join-Path $StudioJbr 'bin\java.exe'
    $keytool = Join-Path $StudioJbr 'bin\keytool.exe'
    if (-not (Test-Path -LiteralPath $javaExe) -or -not (Test-Path -LiteralPath $keytool)) {
        throw "The Android Studio JDK was not found at $StudioJbr. Install Android Studio (the JDK on PATH is too new for this build)."
    }
    Use-Env 'JAVA_HOME' $StudioJbr
    Use-Env 'PATH' ("$StudioJbr\bin;" + (Get-EnvValue 'PATH'))
    $javaVersion = @((Invoke-Tool $javaExe @('-version')).Lines | Select-Object -First 1)
    if ($javaVersion.Count -gt 0) { Write-Ok "JAVA_HOME is the Android Studio JDK: $($javaVersion[0])" }

    $localAppData = Get-EnvValue 'LOCALAPPDATA'
    if ([string]::IsNullOrWhiteSpace($localAppData)) { throw 'LOCALAPPDATA is not set, so the Android SDK cannot be found.' }
    $sdk = Join-Path $localAppData 'Android\Sdk'
    if (-not (Test-Path -LiteralPath (Join-Path $sdk 'platforms'))) {
        throw "The Android SDK was not found at $sdk. Install it from Android Studio (SDK Manager)."
    }
    Use-Env 'ANDROID_HOME' $sdk
    Use-Env 'ANDROID_SDK_ROOT' $sdk
    $buildTools = Find-BuildTools $sdk
    $apksigner = Join-Path $buildTools 'apksigner.bat'
    $aapt2 = Join-Path $buildTools 'aapt2.exe'
    Write-Ok "ANDROID_HOME is the SDK in your profile (build-tools $(Split-Path -Leaf $buildTools))"

    Assert-FirebaseFile
    Assert-VersionCode

    $keystoreDigest = Get-KeystoreDigest $keytool
    Write-Ok 'the upload keystore opens with that alias and store password'

    foreach ($tool in @('node', 'npx.cmd')) {
        if ($null -eq (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool was not found on PATH. Install Node.js." }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'node_modules\expo'))) {
        throw 'node_modules is missing. Run npm ci in the repository first (this script never installs packages).'
    }
    Write-Ok 'node, npx and the installed packages are there'
    Write-LongPathWarning

    if ($CheckOnly) {
        Write-Host ''
        Write-Host 'Checks passed. Nothing was built (-CheckOnly).'
        return
    }

    Write-Step '2. Module list'
    Invoke-Streaming 'The module list step' 'node' @('scripts/gen-modules.mjs')

    Write-Step '3. Prebuild (a clean android folder from app.config.ts and the plugins)'
    Use-Env 'CI' '1'
    try {
        Invoke-Streaming 'expo prebuild' 'npx.cmd' @('expo', 'prebuild', '--platform', 'android', '--clean', '--no-install')
    }
    finally {
        Reset-Env 'CI'
    }

    Write-Step '4. Gradle assembleRelease (this takes a while)'
    $androidDir = Join-Path $RepoRoot 'android'
    Assert-PrebuildManifest $androidDir
    $gradlew = Join-Path $androidDir 'gradlew.bat'
    if (-not (Test-Path -LiteralPath $gradlew)) { throw 'The prebuild did not create android\gradlew.bat.' }
    $gradleArgs = @('assembleRelease', '--no-daemon')
    if ($Architectures -ne '') { $gradleArgs += "-PreactNativeArchitectures=$Architectures" }
    if ($MaxWorkers -gt 0) { $gradleArgs += "--max-workers=$MaxWorkers" }
    Push-Location -LiteralPath $androidDir
    # The JS bundle step runs `expo export:embed`, which reads CI as a boolean: an empty CI from the calling shell
    # stops it with "GetEnv.NoBoolean: is not a boolean". CI=1 is what a non-interactive build is anyway.
    Use-Env 'CI' '1'
    try {
        Invoke-Streaming 'Gradle assembleRelease' $gradlew $gradleArgs
    }
    finally {
        Reset-Env 'CI'
        Pop-Location
    }

    Write-Step '5. Checking the APK'
    $builtApk = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
    if (-not (Test-Path -LiteralPath $builtApk)) { throw "Gradle finished but $builtApk does not exist." }

    $identity = Get-ApkIdentity $aapt2 $builtApk
    if ($identity.Package -ne $AndroidPackage) { throw "The APK has the package $($identity.Package), not $AndroidPackage." }
    $wantedCode = Get-EnvValue 'ANDROID_VERSION_CODE'
    if (-not [string]::IsNullOrWhiteSpace($wantedCode) -and $identity.VersionCode -ne $wantedCode) {
        throw "ANDROID_VERSION_CODE is $wantedCode but the APK has version code $($identity.VersionCode)."
    }
    Write-Ok "package $($identity.Package), version $($identity.VersionName), version code $($identity.VersionCode)"

    $verify = Invoke-Tool $apksigner @('verify', '--print-certs', $builtApk)
    if ($verify.ExitCode -ne 0) { throw 'apksigner does not accept the signature of the APK.' }
    $certText = $verify.Lines -join "`n"
    if ($certText -match 'Android Debug') { throw 'The APK is signed with the Android debug key. It is not handed over.' }
    if ($certText -notmatch 'certificate SHA-256 digest: ([0-9a-fA-F]{64})') { throw 'apksigner did not print the SHA-256 digest of the signing certificate.' }
    $apkDigest = $Matches[1].ToLowerInvariant()
    if ($apkDigest -ne $keystoreDigest) {
        throw 'The APK is not signed with the key of the upload keystore that was given. It is not handed over.'
    }
    Write-Ok 'signed with the upload key'

    Assert-PushOwner $aapt2 $builtApk

    Write-Step '6. Output'
    $dist = Join-Path $RepoRoot 'dist'
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    $target = Join-Path $dist "CoraFlow-$($identity.VersionName)-$($identity.VersionCode).apk"
    Copy-Item -LiteralPath $builtApk -Destination $target -Force
    $apkHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $target).Hash.ToLowerInvariant()
    $sizeMb = [math]::Round((Get-Item -LiteralPath $target).Length / 1MB, 1)

    Write-Host ''
    Write-Host "APK:      $target ($sizeMb MB)"
    Write-Host "SHA-256:  $apkHash"
    Write-Host ''
    Write-Host 'apksigner verify --print-certs (certificate digests are public):'
    $verify.Lines | Where-Object { $_ -notlike 'WARNING:*' } | ForEach-Object { Write-Host "  $_" }
    $warnings = @($verify.Lines | Where-Object { $_ -like 'WARNING:*' })
    $warnings | Select-Object -First 5 | ForEach-Object { Write-Host "  $_" }
    if ($warnings.Count -gt 5) { Write-Host "  (and $($warnings.Count - 5) more apksigner warnings)" }

    $colonHex = (($apkDigest -replace '(..)', '$1:').TrimEnd(':')).ToUpperInvariant()
    Write-Host ''
    Write-Host 'For passkeys on this APK (the portal setting and assetlinks.json must list this key):'
    Write-Host "  assetlinks.json sha256_cert_fingerprints:  $colonHex"
    Write-Host "  PASSKEY_ANDROID_KEY_HASHES entry:           $(ConvertTo-Base64Url $apkDigest)"
    Write-Host ''
    Write-Host 'Install it only after uninstalling the Play Store app: that one is signed by Google''s app-signing key, so this APK cannot update it.'
}
catch {
    Write-Host ''
    Write-Host "build-android-apk: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    Restore-AllEnv
    Pop-Location
}
