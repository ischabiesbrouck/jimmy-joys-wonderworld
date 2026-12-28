# Downloads the church artworks (Wikimedia Commons, public domain / CC only) into public/art/churches/<church>/
# and writes public/art/churches/CREDITS.md with author, licence and source page for every file.
# Run once from the project root:  powershell -ExecutionPolicy Bypass -File scripts/fetch-church-art.ps1
# (ASCII only on purpose: Windows PowerShell 5.1 reads scripts as ANSI.)

$ErrorActionPreference = 'Stop'
$ua = @{ 'User-Agent' = 'WonderCityExplorers-ArtFetch/1.0 (educational offline game)' }
$root = Join-Path $PSScriptRoot '..\public\art\churches'

$agrave = [char]0x00E0
$endash = [char]0x2013

# church, local file, Commons title, max width (0 = original)
$list = @(
  @('sint-baafs', 'lam-gods.jpg', 'Lamgods open.jpg', 4096),
  @('sint-baafs', 'bekering-bavo.jpg', 'De bekering van de heilige Bavo, Peter Paul Rubens, Sint-Baafskathedraal.jpg', 0),
  # (1920 px: one of Wikimedia's standard thumbnail sizes; big originals get refused to scripts.)
  @('antwerpen', 'kruisoprichting.jpg', 'Peter Paul Rubens - Raising of the Cross - 1610.jpg', 1920),
  @('antwerpen', 'kruisafneming.jpg', 'Peter Paul Rubens - Triptych of the Descent from the Cross.jpg', 1920),
  @('notre-dame', 'roosvenster-noord.jpg', 'North rose window of Notre-Dame de Paris, Aug 2010.jpg', 1920),
  @('sint-pieter', 'interieur-pannini.jpg', 'Pannini, Giovanni Paolo - Inneres von St. Peter in Rom - 1755.jpg', 1920),
  @('sint-pieter', 'pieta.jpg', ("Piet" + $agrave + " by Michelangelo, St. Peter's Basilica (32746521038).jpg"), 1920),
  @('lateranen', 'gevel-1870.jpg', 'Giacomo Brogi - Facade of the Archbasilica of St. John Lateran in Rome 56 MP albumen print (Rome ca. 1870, Polona F.12375).jpg', 1920)
)

function Strip-Html($s) {
  if (-not $s) { return '' }
  return (($s -replace '<[^>]+>', '') -replace '\s+', ' ').Trim()
}

$credits = @('# Church artworks', '', 'All files come from Wikimedia Commons. Public-domain works may be used freely; CC-licensed photos are credited here and on their plaque in the game.', '')
$total = 0
foreach ($item in $list) {
  $church, $file, $title, $width = $item
  $dir = Join-Path $root $church
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $q = "https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl&titles=" + [uri]::EscapeDataString("File:$title")
  if ($width -gt 0) { $q += "&iiurlwidth=$width" }
  $r = $null
  for ($try = 0; $try -lt 4 -and -not $r; $try++) {
    Start-Sleep -Seconds (3 + $try * 6)
    try { $r = Invoke-RestMethod -Uri $q -Headers $ua } catch { Write-Host "  retry ($($_.Exception.Message))" }
  }
  if (-not $r) { throw "No answer for $title" }
  $page = $r.query.pages.PSObject.Properties.Value | Select-Object -First 1
  if (-not $page.imageinfo) { throw "Not found on Commons: $title" }
  $ii = $page.imageinfo[0]
  $url = if ($width -gt 0 -and $ii.thumburl) { $ii.thumburl } else { $ii.url }
  $out = Join-Path $dir $file
  if (-not (Test-Path $out)) {
    # Wikimedia asks bots to go slowly: wait between files, and much longer after a "too many requests".
    $ok = $false
    for ($try = 0; $try -lt 5 -and -not $ok; $try++) {
      Start-Sleep -Seconds (8 + $try * 60)
      try {
        Invoke-WebRequest -Uri $url -Headers $ua -OutFile $out -UseBasicParsing
        $ok = $true
      } catch {
        if (Test-Path $out) { Remove-Item $out -Force }
        $code = $null
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        Write-Host "  waiting, server busy (try $($try + 1), HTTP $code)"
      }
    }
    if (-not $ok) { throw "Download failed: $title" }
  }
  $size = (Get-Item $out).Length
  $total += $size
  $lic = $ii.extmetadata.LicenseShortName.value
  $artist = Strip-Html $ii.extmetadata.Artist.value
  $credits += "- ``$church/$file``: $title. By $artist. Licence: $lic. Source: $($ii.descriptionurl)"
  Write-Host ("{0}/{1}  {2:N1} MB  {3}" -f $church, $file, ($size / 1MB), $lic)
}
$credits += ''
Set-Content -Path (Join-Path $root 'CREDITS.md') -Value $credits -Encoding UTF8
Write-Host ("Total: {0:N1} MB" -f ($total / 1MB))
