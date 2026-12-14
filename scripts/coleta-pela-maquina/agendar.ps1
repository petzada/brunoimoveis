# Cria (ou recria) a tarefa diária do Windows que roda `pnpm coleta:maquina` (coleta da Caixa pela
# máquina do fundador; ver o cabeçalho de scripts/coleta-pela-maquina.ts).
#
#   powershell -ExecutionPolicy Bypass -File scripts\coleta-pela-maquina\agendar.ps1 [-Hora 07:00]
#
# Roda todo dia no horário, só com o usuário logado (o login do wrangler fica no perfil dele). Se o PC
# estiver desligado ou dormindo no horário, roda assim que ele voltar (StartWhenAvailable). Uma
# execução por vez: a trava do script ignora uma segunda chamada no mesmo período.
param([string]$Hora = '07:00')

$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$nome = 'Leiloes - coleta da Caixa'
$pnpm = (Get-Command pnpm.cmd -ErrorAction SilentlyContinue).Source
if (-not $pnpm) { throw 'pnpm.cmd não encontrado no PATH.' }

$acao = New-ScheduledTaskAction -Execute 'cmd.exe' `
  -Argument "/c `"`"$pnpm`" coleta:maquina`"" -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -Daily -At $Hora
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 4) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $config `
  -Principal $principal -Description 'Coleta diária da Caixa (brunoimoveis). Log em .dados-locais\coleta-pela-maquina\' `
  -Force | Out-Null
Get-ScheduledTask -TaskName $nome | Select-Object TaskName, State
(Get-ScheduledTaskInfo -TaskName $nome).NextRunTime
