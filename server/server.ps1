# Local test server: static files + sign-up / login / records (Windows PowerShell 5.1)
#
# Run:   powershell -NoProfile -ExecutionPolicy Bypass -File server\server.ps1
# Open:  http://127.0.0.1:8792/start.html
#
# - Listens on 127.0.0.1 only (this computer only).
# - User data lives in server\data\users.json and server\data\records.json.
#   The whole server\data\ folder is in .gitignore and is never served as a static file.
# - Passwords are never stored. Only a salted PBKDF2-SHA256 hash is stored (one-way).
# - The server file is ASCII on purpose: error codes are returned, auth.js shows the Korean text.
param([int]$Port = 8792)

$ErrorActionPreference = 'Stop'
$ServerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $ServerDir
$DataDir = Join-Path $ServerDir 'data'
New-Item -ItemType Directory -Force $DataDir | Out-Null
$UsersFile = Join-Path $DataDir 'users.json'
$RecordsFile = Join-Path $DataDir 'records.json'
$utf8 = New-Object Text.UTF8Encoding($false)
$Iterations = 100000
$SessionHours = 12
$MaxRecordsPerUser = 100

$Sessions = @{}   # token -> @{ id; exp }
$Fails = @{}      # id -> @{ n; until }
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()

function Read-JsonList([string]$file) {
  if (-not (Test-Path -LiteralPath $file)) { return @() }
  $t = [IO.File]::ReadAllText($file, $utf8)
  if ([string]::IsNullOrWhiteSpace($t)) { return @() }
  # Windows PowerShell 5.1 returns a JSON array as ONE object, so flatten it into a plain list
  $parsed = ConvertFrom-Json $t
  $out = New-Object System.Collections.ArrayList
  foreach ($x in @($parsed)) {
    if ($x -is [array]) { foreach ($y in $x) { if ($null -ne $y) { [void]$out.Add($y) } } }
    elseif ($null -ne $x) { [void]$out.Add($x) }
  }
  return $out.ToArray()   # callers wrap the call in @(...) so zero or one item still gives an array
}
function Write-JsonList([string]$file, $list) {
  # flatten nested arrays, then serialize item by item: ConvertTo-Json on arrays can wrap them as {"value":[...],"Count":n} in Windows PowerShell 5.1
  $flat = New-Object System.Collections.ArrayList
  $stack = @($list)
  foreach ($x in $stack) {
    if ($x -is [array]) { foreach ($y in $x) { if ($null -ne $y) { [void]$flat.Add($y) } } }
    elseif ($null -ne $x) { [void]$flat.Add($x) }
  }
  $parts = New-Object System.Collections.ArrayList
  foreach ($item in $flat) { [void]$parts.Add((ConvertTo-Json -InputObject $item -Depth 6 -Compress)) }
  $json = '[' + ($parts -join ',') + ']'
  $tmp = "$file.tmp"
  [IO.File]::WriteAllText($tmp, $json, $utf8)
  Move-Item -LiteralPath $tmp -Destination $file -Force
}
function New-RandomBytes([int]$n) { $b = New-Object byte[] $n; $rng.GetBytes($b); return ,$b }
function Get-PwHash([string]$pw, [byte[]]$salt, [int]$iter) {
  $k = New-Object Security.Cryptography.Rfc2898DeriveBytes($pw, $salt, $iter, [Security.Cryptography.HashAlgorithmName]::SHA256)
  try { return [Convert]::ToBase64String($k.GetBytes(32)) } finally { $k.Dispose() }
}
function Test-SameString([string]$a, [string]$b) {
  # constant-time compare
  $x = [Text.Encoding]::UTF8.GetBytes($a); $y = [Text.Encoding]::UTF8.GetBytes($b)
  $d = $x.Length -bxor $y.Length
  $n = [Math]::Min($x.Length, $y.Length)
  for ($i = 0; $i -lt $n; $i++) { $d = $d -bor ($x[$i] -bxor $y[$i]) }
  return ($d -eq 0)
}

function Send-Bytes($c, [int]$code, [string]$type, [byte[]]$bytes) {
  $c.Response.StatusCode = $code
  $c.Response.ContentType = $type
  $c.Response.Headers.Add('Cache-Control', 'no-store')
  $c.Response.Headers.Add('X-Content-Type-Options', 'nosniff')
  $c.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}
function Send-Json($c, [int]$code, $obj) {
  Send-Bytes $c $code 'application/json; charset=utf-8' ($utf8.GetBytes((ConvertTo-Json -InputObject $obj -Depth 6 -Compress)))
}
function Send-Err($c, [int]$code, [string]$err) { Send-Json $c $code @{ ok = $false; error = $err } }

function Read-Body($c, [int]$max = 4096) {
  if ($c.Request.ContentLength64 -gt $max) { return $null }
  $sr = New-Object IO.StreamReader($c.Request.InputStream, $utf8)
  $t = $sr.ReadToEnd()
  try { return (ConvertFrom-Json $t) } catch { return $null }
}
function Get-SessionUser($c) {
  $h = $c.Request.Headers['Authorization']
  if ($h -and $h -match '^Bearer ([0-9a-f]{64})$') {
    $tok = $Matches[1]
    if ($Sessions.ContainsKey($tok)) {
      if ($Sessions[$tok].exp -gt (Get-Date)) { return @{ token = $tok; id = $Sessions[$tok].id } }
      $Sessions.Remove($tok)
    }
  }
  return $null
}
function New-Session([string]$id) {
  $raw = New-RandomBytes 32
  $tok = ($raw | ForEach-Object { $_.ToString('x2') }) -join ''
  $Sessions[$tok] = @{ id = $id; exp = (Get-Date).AddHours($SessionHours) }
  return $tok
}

$Sources = @('taste', 'helper-ai', 'helper-rule')
function Limit-Text($v, [int]$max) {
  if ($null -eq $v) { return $null }
  $t = ([string]$v).Trim()
  if ($t.Length -eq 0) { return $null }
  if ($t.Length -gt $max) { $t = $t.Substring(0, $max) }
  return $t
}
function Convert-RecordOut($r) {
  # what the screen may see: never the user name
  return @{ rid = $r.rid; at = $r.at; source = $r.source; conditions = $r.conditions; picks = @($r.picks) }
}
$l = New-Object Net.HttpListener
$l.Prefixes.Add("http://127.0.0.1:$Port/")
$l.Start()
Write-Host "Server on http://127.0.0.1:$Port/  (Ctrl+C to stop)"
Write-Host "User data: $DataDir"

$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.md' = 'text/markdown; charset=utf-8'; '.txt' = 'text/plain; charset=utf-8'
  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'
}

while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $path = $c.Request.Url.AbsolutePath
    $method = $c.Request.HttpMethod

    if ($path -eq '/config.js') {
      # the repo config.js (auth off) plus a server override that turns auth on for this local server
      $base = [IO.File]::ReadAllText((Join-Path $Root 'config.js'), $utf8)
      Send-Bytes $c 200 'text/javascript; charset=utf-8' ($utf8.GetBytes($base + "`nwindow.JEJU_CONFIG.auth = { mode: 'server', endpoint: '' };`n"))
    }
    elseif ($path -eq '/api/signup' -and $method -eq 'POST') {
      $b = Read-Body $c
      if ($null -eq $b) { Send-Err $c 400 'bad_request' }
      else {
        $id = ([string]$b.id).Trim().ToLowerInvariant(); $pw = [string]$b.password
        if ($id -notmatch '^[a-z0-9_]{4,20}$') { Send-Err $c 400 'bad_id' }
        elseif ($pw.Length -lt 8 -or $pw.Length -gt 64) { Send-Err $c 400 'bad_pw' }
        elseif ($pw -eq $id) { Send-Err $c 400 'same' }
        else {
          $users = @(Read-JsonList $UsersFile)
          if (@($users | Where-Object { $_.id -eq $id }).Count -gt 0) { Send-Err $c 409 'taken' }
          else {
            $salt = New-RandomBytes 16
            $users += [pscustomobject]@{
              id = $id; algo = 'PBKDF2-SHA256'; iter = $Iterations
              salt = [Convert]::ToBase64String($salt); hash = (Get-PwHash $pw $salt $Iterations)
              createdAt = (Get-Date).ToString('o')
            }
            Write-JsonList $UsersFile $users
            Send-Json $c 200 @{ ok = $true; id = $id; token = (New-Session $id) }
          }
        }
      }
    }
    elseif ($path -eq '/api/login' -and $method -eq 'POST') {
      $b = Read-Body $c
      if ($null -eq $b) { Send-Err $c 400 'bad_request' }
      else {
        $id = ([string]$b.id).Trim().ToLowerInvariant(); $pw = [string]$b.password
        if ($Fails.ContainsKey($id) -and $Fails[$id].until -gt (Get-Date)) { Send-Err $c 429 'locked' }
        else {
          $u = @(@(Read-JsonList $UsersFile) | Where-Object { $_.id -eq $id }) | Select-Object -First 1
          $ok = $false
          if ($u) { $ok = Test-SameString (Get-PwHash $pw ([Convert]::FromBase64String($u.salt)) ([int]$u.iter)) ([string]$u.hash) }
          else { [void](Get-PwHash $pw (New-RandomBytes 16) $Iterations) }   # same cost for unknown ids
          if ($ok) { $Fails.Remove($id); Send-Json $c 200 @{ ok = $true; id = $id; token = (New-Session $id) } }
          else {
            if (-not $Fails.ContainsKey($id)) { $Fails[$id] = @{ n = 0; until = [datetime]::MinValue } }
            $Fails[$id].n++
            if ($Fails[$id].n -ge 5) { $Fails[$id].n = 0; $Fails[$id].until = (Get-Date).AddSeconds(60) }
            Send-Err $c 401 'bad_login'
          }
        }
      }
    }
    elseif ($path -eq '/api/logout' -and $method -eq 'POST') {
      $s = Get-SessionUser $c
      if ($s) { $Sessions.Remove($s.token) }
      Send-Json $c 200 @{ ok = $true }
    }
    elseif ($path -eq '/api/me' -and $method -eq 'GET') {
      $s = Get-SessionUser $c
      if ($s) { Send-Json $c 200 @{ ok = $true; id = $s.id } } else { Send-Err $c 401 'unauthorized' }
    }
    elseif ($path -eq '/api/records' -and $method -eq 'POST') {
      $s = Get-SessionUser $c
      if (-not $s) { Send-Err $c 401 'unauthorized' }
      else {
        $b = Read-Body $c 8192
        $picksIn = @()
        if ($null -ne $b) { $picksIn = @($b.picks) }
        if ($null -eq $b -or ($Sources -notcontains [string]$b.source) -or $picksIn.Count -lt 1 -or $picksIn.Count -gt 3) { Send-Err $c 400 'bad_record' }
        else {
          $picks = New-Object System.Collections.ArrayList
          foreach ($pk in $picksIn) {
            $nm = Limit-Text $pk.name 30
            if ($nm) { [void]$picks.Add([pscustomobject]@{ order = ($picks.Count + 1); name = $nm; reason = (Limit-Text $pk.reason 100) }) }
          }
          if ($picks.Count -eq 0) { Send-Err $c 400 'bad_record' }
          else {
            $ci = $b.conditions
            $cond = [pscustomobject]@{ mode = (Limit-Text $ci.mode 20); time = (Limit-Text $ci.time 20); who = (Limit-Text $ci.who 20); walk = (Limit-Text $ci.walk 20); view = (Limit-Text $ci.view 20) }
            $rb = New-RandomBytes 2
            $rid = 'r-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + (($rb | ForEach-Object { $_.ToString('x2') }) -join '')
            $rec = [pscustomobject]@{ rid = $rid; user = $s.id; at = (Get-Date).ToString('o'); source = [string]$b.source; conditions = $cond; picks = @($picks.ToArray()) }
            $all = @(Read-JsonList $RecordsFile)
            $all += $rec
            # keep only the newest records per user
            $mine = @($all | Where-Object { $_.user -eq $s.id })
            if ($mine.Count -gt $MaxRecordsPerUser) {
              $dropIds = @($mine | Select-Object -First ($mine.Count - $MaxRecordsPerUser) | ForEach-Object { $_.rid })
              $all = @($all | Where-Object { $dropIds -notcontains $_.rid })
            }
            Write-JsonList $RecordsFile $all
            Send-Json $c 200 @{ ok = $true; rid = $rid }
          }
        }
      }
    }
    elseif ($path -eq '/api/records' -and $method -eq 'GET') {
      $s = Get-SessionUser $c
      if (-not $s) { Send-Err $c 401 'unauthorized' }
      else {
        # only this user's records, newest first
        $mine = @(@(Read-JsonList $RecordsFile) | Where-Object { $_.user -eq $s.id } | Sort-Object at -Descending | Select-Object -First $MaxRecordsPerUser | ForEach-Object { Convert-RecordOut $_ })
        Send-Json $c 200 @{ ok = $true; records = $mine }
      }
    }
    elseif ($path -match '^/api/records/(r-[0-9a-f-]{10,40})$' -and ($method -eq 'GET' -or $method -eq 'DELETE')) {
      $rid = $Matches[1]
      $s = Get-SessionUser $c
      if (-not $s) { Send-Err $c 401 'unauthorized' }
      else {
        $all = @(Read-JsonList $RecordsFile)
        $rec = @($all | Where-Object { $_.rid -eq $rid -and $_.user -eq $s.id }) | Select-Object -First 1
        if (-not $rec) { Send-Err $c 404 'not_found' }   # also the answer for another user's record number
        elseif ($method -eq 'GET') { Send-Json $c 200 @{ ok = $true; record = (Convert-RecordOut $rec) } }
        else {
          Write-JsonList $RecordsFile @($all | Where-Object { $_.rid -ne $rid })
          Send-Json $c 200 @{ ok = $true }
        }
      }
    }
    elseif ($path.StartsWith('/api/')) { Send-Err $c 404 'not_found' }
    elseif ($method -ne 'GET') { Send-Err $c 405 'method' }
    else {
      $rel = [Uri]::UnescapeDataString($path.TrimStart('/'))
      if ($rel -eq '') { $rel = 'start.html' }
      $full = [IO.Path]::GetFullPath((Join-Path $Root $rel))
      $under = $full.Substring([Math]::Min($full.Length, $Root.Length)).TrimStart('\', '/')
      $blocked = ($under -match '^(server|\.git)([\\/]|$)') -or ($under -match '(^|[\\/])\.')
      if ((-not $blocked) -and $full.StartsWith($Root + '\') -and (Test-Path -LiteralPath $full -PathType Leaf)) {
        $ext = [IO.Path]::GetExtension($full).ToLower()
        $t = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
        Send-Bytes $c 200 $t ([IO.File]::ReadAllBytes($full))
      } else { Send-Err $c 404 'not_found' }
    }
  }
  catch {
    # log the error text only (never request bodies, so no passwords can end up in the log)
    try { Add-Content -LiteralPath (Join-Path $DataDir 'error.log') -Value ("{0} {1} {2} line {3}" -f (Get-Date -Format s), $path, $_.Exception.Message, $_.InvocationInfo.ScriptLineNumber) } catch {}
    try { $c.Response.StatusCode = 500 } catch {}
  }
  finally { try { $c.Response.Close() } catch {} }
}
