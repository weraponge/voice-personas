# Tiny static file server for this folder. No dependencies: uses the HTTP
# listener built into Windows. Only answers on localhost.
param(
  [int]$Port = 8787,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
# Sent with every answer, so a second start can tell "this app is already
# running" from "another program has the port".
# The value is a fingerprint of this folder's path (plain letters and digits,
# so a folder name in any language is safe to send).
$marker = 'X-Local-App'
$sha = [Security.Cryptography.SHA1]::Create()
$markerValue = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))).Replace('-', '').Substring(0, 16)
$types = @{
  '.html'  = 'text/html; charset=utf-8'
  '.js'    = 'text/javascript; charset=utf-8'
  '.css'   = 'text/css; charset=utf-8'
  '.json'  = 'application/json; charset=utf-8'
  '.txt'   = 'text/plain; charset=utf-8'
  '.svg'   = 'image/svg+xml'
  '.png'   = 'image/png'
  '.jpg'   = 'image/jpeg'
  '.jpeg'  = 'image/jpeg'
  '.webp'  = 'image/webp'
  '.gif'   = 'image/gif'
  '.ico'   = 'image/x-icon'
  '.woff2' = 'font/woff2'
  '.wav'   = 'audio/wav'
  '.mp3'   = 'audio/mpeg'
  '.webmanifest' = 'application/manifest+json'
}

$url = "http://localhost:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try {
  $listener.Start()
} catch {
  # Port taken. If it is this app already running, just open it.
  $already = $false
  try {
    $probe = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3
    $already = $probe.Headers[$marker] -eq $markerValue
  } catch { }
  if ($already) {
    Write-Host "Already running at $url"
    if (-not $NoBrowser) { Start-Process $url }
    exit 0
  }
  Write-Host "Could not start on port $Port ($($_.Exception.Message))."
  Write-Host "Try another port:  powershell -ExecutionPolicy Bypass -File serve.ps1 -Port 8790"
  exit 1
}

Write-Host ""
Write-Host "  Running at $url"
Write-Host "  Leave this window open while you use it. Press Ctrl+C to stop."
Write-Host ""
if (-not $NoBrowser) { Start-Process $url }

function Send-Text($response, [int]$status, [string]$text) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($text)
  $response.StatusCode = $status
  $response.ContentType = 'text/plain; charset=utf-8'
  $response.ContentLength64 = $bytes.Length
  $response.OutputStream.Write($bytes, 0, $bytes.Length)
}

try {
  while ($listener.IsListening) {
    $pending = $listener.GetContextAsync()
    while (-not $pending.AsyncWaitHandle.WaitOne(250)) { }   # keeps Ctrl+C responsive
    $context = $pending.GetAwaiter().GetResult()
    $response = $context.Response
    try {
      $response.Headers[$marker] = $markerValue
      $rel = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
      if ($rel -eq '') { $rel = 'index.html' }
      $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
      $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
      $inside = $full.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
      $hidden = ($rel -split '[\\/]') | Where-Object { $_.StartsWith('.') }
      # Windows PowerShell cannot open a path longer than 260 characters
      # unless it is written this way.
      $disk = if ($full -match '^[A-Za-z]:\\') { '\\?\' + $full } else { $full }

      if ($context.Request.HttpMethod -ne 'GET') {
        Send-Text $response 405 'Method not allowed'
      } elseif ($inside -and -not $hidden -and $types.ContainsKey($ext) -and [IO.File]::Exists($disk)) {
        $bytes = [IO.File]::ReadAllBytes($disk)
        $response.StatusCode = 200
        $response.ContentType = $types[$ext]
        $response.Headers['Cache-Control'] = 'no-store'
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else {
        Send-Text $response 404 'Not found'
      }
    } catch {
      # A dropped connection should never take the server down.
    } finally {
      try { $response.Close() } catch { }
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
