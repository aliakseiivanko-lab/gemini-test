$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8765
while ($true) {
  try {
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$port/")
    $listener.Start()
    break
  } catch {
    $port++
    if ($port -gt 8800) { Write-Host 'Cannot start local server'; Read-Host; exit 1 }
  }
}
Start-Process "http://localhost:$port/editor.html"
Write-Host "Editor: http://localhost:$port/editor.html"
Write-Host 'Keep this window open while editing.'
while ($listener.IsListening) {
  $ctx = $listener.GetContext(); $req = $ctx.Request; $res = $ctx.Response
  try {
    $res.Headers['Cache-Control'] = 'no-store'
    $path = [Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($path -eq '/__save' -and $req.HttpMethod -eq 'POST') {
      $name = [IO.Path]::GetFileName([Uri]::UnescapeDataString($req.QueryString['name']))
      if (-not $name) { throw 'no name' }
      $ms = New-Object IO.MemoryStream
      $req.InputStream.CopyTo($ms)
      [IO.File]::WriteAllBytes((Join-Path $root $name), $ms.ToArray())
      $b = [Text.Encoding]::UTF8.GetBytes('OK')
      $res.StatusCode = 200; $res.ContentType = 'text/plain'; $res.OutputStream.Write($b, 0, $b.Length)
    } else {
      if ($path -eq '/') { $path = '/editor.html' }
      $rootFull = [IO.Path]::GetFullPath($root)
      $full = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
      if (-not $full.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
        $res.StatusCode = 404
      } else {
        $bytes = [IO.File]::ReadAllBytes($full)
        $types = @{'.html'='text/html; charset=utf-8';'.js'='application/javascript; charset=utf-8';'.css'='text/css; charset=utf-8';'.png'='image/png';'.jpg'='image/jpeg';'.svg'='image/svg+xml';'.ico'='image/x-icon'}
        $res.ContentType = $types[[IO.Path]::GetExtension($full).ToLower()]
        if (-not $res.ContentType) { $res.ContentType = 'application/octet-stream' }
        $res.StatusCode = 200; $res.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    }
  } catch {
    try { $res.StatusCode = 500 } catch {}
  }
  try { $res.Close() } catch {}
}
