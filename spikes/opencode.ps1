# DISPOSABLE SPIKE - not production code.
# Reads OpenCode Go usage twice. The key is typed masked and is never stored or printed.
$key = Read-Host 'OpenCode Go API key' -MaskInput
$h = @{ Authorization = "Bearer $key" }; $key = $null
1..2 | ForEach-Object {
  $r = Invoke-WebRequest 'https://opencode.ai/inference/go/v1/usage' -Headers $h -UserAgent 'argos-spike/0.0' -MaximumRedirection 0 -TimeoutSec 15 -SkipHttpErrorCheck
  "read $_ : HTTP $($r.StatusCode)"
  if ($r.StatusCode -eq 200) { $u = ($r.Content | ConvertFrom-Json).usage; 'rolling','weekly','monthly' | ForEach-Object { "  $_ : $($u.$_.percent)% used, $($u.$_.status), resets $($u.$_.resetsAt)" } }
}
$h = $null
