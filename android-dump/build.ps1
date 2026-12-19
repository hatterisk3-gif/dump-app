# Windows, JDK 17+ and Android SDK 35. Keep the signing key outside the Pages site.
$ErrorActionPreference = 'Stop'
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
$tools = "$sdk\build-tools\35.0.0"
$platform = "$sdk\platforms\android-35\android.jar"
$root = Split-Path $PSScriptRoot
$work = Join-Path $env:TEMP ("dump-" + [guid]::NewGuid())
$keys = "$env:USERPROFILE\.android\dump-mobile"
$key = "$keys\release.p12"
function Run($exe) {
    & $exe @args
    if ($LASTEXITCODE -ne 0) { throw "$exe failed: $LASTEXITCODE" }
}
New-Item -ItemType Directory -Force -Path "$work\res\drawable-nodpi","$work\classes","$work\generated",$keys | Out-Null
Push-Location $work
try {
    Copy-Item "$root\icon-512.png" res\drawable-nodpi\icon.png
    Copy-Item "$PSScriptRoot\res\*" res -Recurse
    Run "$tools\aapt2.exe" compile --dir res -o res.zip
    Run "$tools\aapt2.exe" link -o base.apk -I $platform --java generated --manifest "$PSScriptRoot\AndroidManifest.xml" res.zip
    Run javac -encoding UTF-8 --release 11 -classpath $platform -d classes generated\dev\dumpapp\mobile\R.java `
        "$PSScriptRoot\MainActivity.java" "$PSScriptRoot\PhotoPicker.java" "$PSScriptRoot\LaunchOpening.java"
    Run jar cf classes.jar -C classes .
    Run "$tools\d8.bat" --lib $platform --min-api 29 --output . classes.jar
    Run jar uf base.apk classes.dex
    Run "$tools\zipalign.exe" -f 4 base.apk aligned.apk
    if (!(Test-Path $key)) {
        if ((Test-Path "$root\dump.apk") -or (Test-Path "$keys\password.txt")) {
            throw "Restore the original signing key before publishing updates."
        }
        $env:DUMP_KEY_PASS = [guid]::NewGuid().ToString('N')
        Run keytool -genkeypair -keystore $key -storetype PKCS12 '-storepass:env' DUMP_KEY_PASS -alias dump -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=DUMP"
        Set-Content -Path "$keys\password.txt" -Value $env:DUMP_KEY_PASS -Encoding ASCII
    }
    Run "$tools\apksigner.bat" sign --ks $key --ks-pass "file:$keys\password.txt" --out dump.apk aligned.apk
    Run "$tools\apksigner.bat" verify --verbose dump.apk
    Copy-Item dump.apk "$root\dump.apk" -Force
} finally {
    $env:DUMP_KEY_PASS = $null
    Pop-Location
    Remove-Item -Recurse -Force $work
}
