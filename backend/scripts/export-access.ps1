param([Parameter(Mandatory)][string]$AccessFile, [Parameter(Mandatory)][string]$OutputFile)
$ErrorActionPreference = 'Stop'
$copy = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString() + '.accdb')
Copy-Item -LiteralPath $AccessFile -Destination $copy
try {
    $dao = New-Object -ComObject DAO.DBEngine.120
    $db = $dao.OpenDatabase($copy, $false, $true)
    try {
        $tables = [ordered]@{}
        foreach ($table in $db.TableDefs) {
            if ($table.Name -like 'MSys*' -or $table.Name -like '~*') { continue }
            $records = $db.OpenRecordset("SELECT * FROM [$($table.Name)]")
            try {
                $tables[$table.Name] = @(while (!$records.EOF) {
                    $row = [ordered]@{}
                    foreach ($field in $records.Fields) {
                        $value = $field.Value
                        if ($null -eq $value -or $value -is [DBNull]) {
                            $row[$field.Name] = $null
                            continue
                        }
                        $row[$field.Name] = switch ($field.Type) {
                            { $_ -in 104, 109 } {
                                ,@(try {
                                    while (!$value.EOF) {
                                        $value.Fields.Item(0).Value
                                        $value.MoveNext()
                                    }
                                } finally { $value.Close() })
                            }
                            8 { if ($null -ne $value -and $value -ne [DBNull]::Value) { $value.ToString('yyyy-MM-ddTHH:mm:ss.fff')+'Z' } }
                            20 { $value.ToString([Globalization.CultureInfo]::InvariantCulture) }
                            default { $value }
                        }
                    }
                    $row
                    $records.MoveNext()
                })
            } finally { $records.Close() }
        }
        $json = [ordered]@{
            source = Split-Path -Leaf $AccessFile
            sha256 = (Get-FileHash -LiteralPath $copy).Hash
            tables = $tables
        } | ConvertTo-Json -Depth 12
        $output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile)
        $stream = [IO.File]::Open($output, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
        try {
            $writer = [IO.StreamWriter]::new($stream, [Text.UTF8Encoding]::new($false))
            try { $writer.Write($json) } finally { $writer.Dispose() }
        } finally { $stream.Dispose() }
    } finally { $db.Close() }
} finally { Remove-Item -LiteralPath $copy }

