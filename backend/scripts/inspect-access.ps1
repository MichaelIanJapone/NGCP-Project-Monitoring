param([Parameter(Mandatory)][string]$AccessFile)
$ErrorActionPreference = 'Stop'
$copy = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString() + '.accdb')
Copy-Item -LiteralPath $AccessFile -Destination $copy
try {
    $dao = New-Object -ComObject DAO.DBEngine.120
    $db = $dao.OpenDatabase($copy, $false, $true)
    try {
        $tables = foreach ($table in $db.TableDefs) {
            if ($table.Name -like 'MSys*') { continue }
            $rows = $null
            if ($table.Name -notlike 'MSys*') {
                $records = $db.OpenRecordset("SELECT * FROM [$($table.Name)]")
                $rows = 0
                try {
                    while (!$records.EOF) {
                        foreach ($field in $records.Fields) {
                            $value = $field.Value
                            if ($field.Type -ge 101 -and $null -ne $value) {
                                try {
                                    while (!$value.EOF) {
                                        foreach ($entry in $value.Fields) { $null = $entry.Value }
                                        $value.MoveNext()
                                    }
                                } finally { $value.Close() }
                            }
                        }
                        $rows++
                        $records.MoveNext()
                    }
                } finally { $records.Close() }
            }
            [ordered]@{
                name = $table.Name
                rowCount = $rows
                fields = @(foreach ($field in $table.Fields) {
                    $source = $null
                    $bound = $null
                    try { $source = $field.Properties.Item('RowSource').Value } catch {}
                    try { $bound = $field.Properties.Item('BoundColumn').Value } catch {}
                    [ordered]@{
                        name = $field.Name
                        type = $field.Type
                        size = $field.Size
                        required = $field.Required
                        attributes = $field.Attributes
                        lookup = $source
                        boundColumn = $bound
                    }
                })
                indexes = @(foreach ($index in $table.Indexes) {
                    [ordered]@{
                        name = $index.Name
                        unique = $index.Unique
                        primary = $index.Primary
                        fields = @(foreach ($field in $index.Fields) { $field.Name })
                    }
                })
            }
        }
        $relationships = foreach ($relation in $db.Relations) {
            [ordered]@{
                name = $relation.Name
                parent = $relation.Table
                child = $relation.ForeignTable
                attributes = $relation.Attributes
                fields = @(foreach ($field in $relation.Fields) {
                    [ordered]@{ parent = $field.Name; child = $field.ForeignName }
                })
            }
        }
        [ordered]@{
            source = Split-Path -Leaf $AccessFile
            sha256 = (Get-FileHash -LiteralPath $copy).Hash
            tables = @($tables)
            relationships = @($relationships)
        } | ConvertTo-Json -Depth 12
    } finally { $db.Close() }
} finally { Remove-Item -LiteralPath $copy }

