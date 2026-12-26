# Stops the programs that run from the folder of the studio, before its files are replaced or removed. Nothing else is touched.
function Full($p) { [IO.Path]::GetFullPath($p) }  # also writes out short names such as RUNNER~1
$top = (Full (Join-Path $PSScriptRoot '..\..')).TrimEnd('\') + '\'
$all = Get-CimInstance Win32_Process
$ours = $all | Where-Object { $_.ExecutablePath -and (Full $_.ExecutablePath).StartsWith($top, [StringComparison]::OrdinalIgnoreCase) }
$ids = @($ours.ProcessId)
do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId -and $_.Name -in 'python.exe', 'ffmpeg.exe', 'ffprobe.exe', 'node.exe' }).ProcessId | Select-Object -Unique) } while ($ids.Count -gt $n)
$ids | Where-Object { $_ -and $_ -ne $PID } | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500
