param([switch]$Check)

$ErrorActionPreference = 'Stop'
$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) '.env.local'
$settings = @{}
foreach ($line in Get-Content -LiteralPath $envFile) {
    if ($line -match '^\s*(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_SECRET_KEY|CARERELAY_BOOTSTRAP_CLINICIAN_EMAIL)\s*=\s*(.*?)\s*$') {
        $settings[$Matches[1]] = $Matches[2].Trim('"', "'")
    }
}

$project = [uri]$settings['NEXT_PUBLIC_SUPABASE_URL']
$secret = $settings['SUPABASE_SECRET_KEY']
$email = $settings['CARERELAY_BOOTSTRAP_CLINICIAN_EMAIL']
if ($project.Scheme -ne 'https' -or -not $secret -or -not $email) {
    throw 'Set the HTTPS Supabase project URL, secret key, and clinician email in .env.local.'
}

$headers = @{ apikey = $secret; Authorization = "Bearer $secret" }
$projectOrigin = $project.GetLeftPart([System.UriPartial]::Authority)
$adminUrl = "$projectOrigin/auth/v1/admin/users"
$account = $null
$page = 1
try {
    do {
        $reply = Invoke-RestMethod -Uri "${adminUrl}?page=$page&per_page=100" -Headers $headers -UserAgent 'CareRelayLocalAdmin/1.0' -TimeoutSec 15
        $account = $reply.users | Where-Object { $_.email -eq $email } | Select-Object -First 1
        $page++
    } while (-not $account -and @($reply.users).Count -eq 100)
} catch {
    throw 'Supabase could not look up the account. Check your connection and the secret key in .env.local.'
}
if (-not $account.email_confirmed_at) {
    throw 'The configured clinician must have a confirmed email in Supabase.'
}
if ($Check) {
    Write-Output 'The confirmed clinician account is ready for a password reset.'
    return
}

$first = Read-Host -AsSecureString "New password for $email (12 or more characters)"
$second = Read-Host -AsSecureString 'Repeat the new password'
$firstPointer = [IntPtr]::Zero
$secondPointer = [IntPtr]::Zero
try {
    if ($first.Length -lt 12) { throw 'Use at least 12 characters.' }
    $firstPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($first)
    $secondPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($second)
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($firstPointer)
    if ($password -cne [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secondPointer)) {
        throw 'The passwords differ. Run the script again.'
    }
    try {
        $body = @{ password = $password } | ConvertTo-Json -Compress
        $request = @{
            Uri = "$adminUrl/$($account.id)"
            Method = 'Put'
            Headers = $headers
            ContentType = 'application/json; charset=utf-8'
            UserAgent = 'CareRelayLocalAdmin/1.0'
            Body = [Text.Encoding]::UTF8.GetBytes($body)
            TimeoutSec = 15
        }
        Invoke-RestMethod @request | Out-Null
    } catch {
        throw 'Supabase could not update the password. Check the project password rules and your connection.'
    }
    Write-Output 'Password updated. Sign in to CareRelay with the new password.'
} finally {
    if ($firstPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($firstPointer) }
    if ($secondPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secondPointer) }
    $first.Dispose()
    $second.Dispose()
}
