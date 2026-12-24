# Convenience launcher for Windows, including machines without a global Node install.
$ErrorActionPreference = 'Stop'
$candidates = @((Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue).Source,
    (Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'))
foreach ($binary in $candidates) {
    if ($binary -and (Test-Path -LiteralPath $binary -PathType Leaf)) {
        if ([int](& $binary -p "process.versions.node.split('.')[0]") -ge 22) {
            & $binary (Join-Path $PSScriptRoot 'scripts\sync.mjs') @args
            exit $LASTEXITCODE
        }
    }
}
throw 'Node.js 22 or newer is required.'
