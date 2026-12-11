$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
    $stageDir = "$root\build\stage_src"
    if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
    New-Item -ItemType Directory -Force -Path "$stageDir\shaders" | Out-Null

    # Copy JS sources and minify WGSL shader text (strip comments & redundant whitespace safely)
    Get-ChildItem "$root\src\*.js" | ForEach-Object {
        Copy-Item $_.FullName "$stageDir\$($_.Name)" -Force
    }
    Get-ChildItem "$root\src\shaders\*.wgsl" | ForEach-Object {
        $lines = [System.IO.File]::ReadAllLines($_.FullName, [System.Text.Encoding]::UTF8)
        $clean = New-Object System.Collections.Generic.List[string]
        foreach ($ln in $lines) {
            $stripped = ($ln -replace '//.*$', '').Trim()
            if ($stripped.Length -gt 0) {
                $clean.Add($stripped)
            }
        }
        $wgslMin = [string]::Join(" ", $clean)
        $wgslMin = $wgslMin -replace '\s+', ' '
        $wgslMin = $wgslMin -replace '\s*(->|<=|>=|==|!=|&&|\|\||[\{\}\(\)\[\];,:=\+\*\/])\s*', '$1'
        [System.IO.File]::WriteAllText("$stageDir\shaders\$($_.Name)", $wgslMin, (New-Object System.Text.UTF8Encoding($false)))
    }

    # Bundle and minify JS + compacted WGSL via esbuild
    & "$root\tools\esbuild.exe" "$stageDir\main.js" `
        --bundle `
        --minify `
        --format=iife `
        --target=es2022 `
        --loader:.wgsl=text `
        --outfile="$root\build\bundle.min.js"
    if ($LASTEXITCODE -ne 0) { throw "esbuild JS bundle failed" }

    # Minify CSS via esbuild
    & "$root\tools\esbuild.exe" "$root\src\style.css" `
        --minify `
        --outfile="$root\build\style.min.css"
    if ($LASTEXITCODE -ne 0) { throw "esbuild CSS minify failed" }

    $html = [System.IO.File]::ReadAllText("$root\src\template.html", [System.Text.Encoding]::UTF8)
    $css  = [System.IO.File]::ReadAllText("$root\build\style.min.css", [System.Text.Encoding]::UTF8).Trim()
    $js   = [System.IO.File]::ReadAllText("$root\build\bundle.min.js", [System.Text.Encoding]::UTF8).Trim()

    $out = $html.Replace("/*__INLINE_CSS__*/", $css).Replace("/*__INLINE_JS__*/", $js)

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $outPath = "$root\index.html"
    [System.IO.File]::WriteAllText($outPath, $out, $utf8NoBom)

    $rawBytes = [System.IO.File]::ReadAllBytes($outPath)
    $ms = New-Object System.IO.MemoryStream
    $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Optimal, $true)
    $gz.Write($rawBytes, 0, $rawBytes.Length)
    $gz.Dispose()
    $gzBytes = $ms.Length
    $ms.Dispose()

    $minKB = [Math]::Round($rawBytes.Length / 1024.0, 2)
    $gzKB  = [Math]::Round($gzBytes / 1024.0, 2)

    Write-Host "BUILD SUCCESS: index.html"
    Write-Host ("  Minified : {0} bytes ({1} KB / 250 KB budget)" -f $rawBytes.Length, $minKB)
    Write-Host ("  Gzipped  : {0} bytes ({1} KB / 80 KB budget)" -f $gzBytes, $gzKB)
}
finally {
    Pop-Location
}
