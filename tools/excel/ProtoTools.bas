Attribute VB_Name = "ProtoTools"
' Cash-Collect-Proto Excel tools. The source of truth for this module is
' tools/excel/ProtoTools.bas in the repository; re-import it after changes.
'
'   ExportMathConfig      saves the workbook, then writes math\cashcollect.config.json
'   ImportSimResults      loads reports\sim-latest.txt into the "Sim Results" tab
'   ImportSimResultsFile  same, from a report file you pick
'   InstallToolButtons    (one time) creates the "Tools" tab with buttons
Option Explicit

Private Const RESULTS_SHEET As String = "Sim Results"
Private Const TOOLS_SHEET As String = "Tools"
Private Const CONFIG_OUT As String = "math\cashcollect.config.json"
Private Const LATEST_REPORT As String = "reports\sim-latest.txt"

' ---------- Export ----------

Public Sub ExportMathConfig()
    On Error GoTo Failed
    Dim problems As New Collection
    If ExportWorkbook(problems) Then
        MsgBox "Math config exported to " & CONFIG_OUT & ".", vbInformation, "Export Math Config"
    ElseIf problems.Count > 0 Then
        ShowProblems problems
    End If
    Exit Sub
Failed:
    MsgBox "Export failed: " & Err.Description, vbExclamation, "Export Math Config"
End Sub

Private Function ExportWorkbook(ByVal problems As Collection) As Boolean
    Dim root As String, config As String, path As String, ws As Worksheet
    root = RepoRoot()
    If root = "" Then Exit Function
    If ThisWorkbook.ReadOnly Then Err.Raise vbObjectError + 1, , "Open a writable copy before exporting."
    Set ws = FindMathSheet(problems)
    If ws Is Nothing Then Exit Function
    ws.Calculate
    config = BuildConfig(ws, problems)
    If problems.Count > 0 Then Exit Function
    path = root & "\" & CONFIG_OUT
    ThisWorkbook.Save
    config = "{""source"":{""file"":" & JsonString(ThisWorkbook.name) & _
             ",""sha256"":" & JsonString(WorkbookHash(ThisWorkbook.FullName)) & "}," & config & "}" & vbLf
    WriteConfig path, config
    ExportWorkbook = True
End Function

Private Sub ShowProblems(ByVal problems As Collection)
    Dim issue As Variant, page As String
    For Each issue In problems
        If Len(page) + Len(issue) > 850 Then
            MsgBox page, vbExclamation, "Invalid math - export stopped"
            page = ""
        End If
        page = page & "- " & CStr(issue) & vbCrLf
    Next issue
    If Len(page) > 0 Then MsgBox page, vbExclamation, "Invalid math - export stopped"
End Sub

' ---------- Import ----------

Public Sub ImportSimResults()
    On Error GoTo Failed
    Dim root As String
    root = RepoRoot()
    If root = "" Then Exit Sub
    ImportReport root & "\" & LATEST_REPORT, False
    Exit Sub
Failed:
    MsgBox "Import failed: " & Err.Description, vbExclamation, "Import Sim Results"
End Sub

Public Sub ImportSimResultsFile()
    On Error GoTo Failed
    Dim pick As Variant
    pick = Application.GetOpenFilename("Simulation reports (*.txt),*.txt", , "Choose a simulation report")
    If VarType(pick) = vbBoolean Then Exit Sub
    ImportReport CStr(pick), False
    Exit Sub
Failed:
    MsgBox "Import failed: " & Err.Description, vbExclamation, "Import Sim Results"
End Sub

Private Sub ImportReport(ByVal path As String, ByVal silent As Boolean)
    Dim screenWasUpdating As Boolean, errorNumber As Long, errorText As String
    screenWasUpdating = Application.ScreenUpdating
    On Error GoTo Failed
    If ThisWorkbook.ReadOnly Then Err.Raise vbObjectError + 2, , "Open a writable copy to import results."
    If Len(Dir$(path)) = 0 Then
        Err.Raise vbObjectError + 2, , "Report not found: " & path & vbCrLf & "Run ""Run Simulation.bat"" first."
    End If

    Dim text As String, lines() As String, cols() As String
    Dim ws As Worksheet, r As Long, c As Long, n As Long, maxCols As Long, outputRow As Long
    Dim data() As Variant, value As String
    text = Replace$(ReadText(path), vbCrLf, vbLf)
    text = Replace$(text, vbCr, vbLf)
    If Left$(text, 1) = ChrW$(&HFEFF) Then text = Mid$(text, 2)
    lines = Split(text, vbLf)
    For r = LBound(lines) To UBound(lines)
        If Len(lines(r)) > 0 Then
            n = n + 1
            cols = Split(lines(r), vbTab)
            If UBound(cols) + 1 > maxCols Then maxCols = UBound(cols) + 1
        End If
    Next r
    If n = 0 Then Err.Raise vbObjectError + 2, , "The report is empty."
    If n > 1048574 Or maxCols > 16384 Then Err.Raise vbObjectError + 2, , "The report is too large for Excel."

    ReDim data(1 To n, 1 To maxCols)
    For r = LBound(lines) To UBound(lines)
        If Len(lines(r)) > 0 Then
            outputRow = outputRow + 1
            cols = Split(lines(r), vbTab)
            For c = 0 To UBound(cols)
                value = cols(c)
                If Len(value) > 32767 Then Err.Raise vbObjectError + 2, , "A report cell is too long for Excel."
                If IsPlainNumber(value) Then
                    data(outputRow, c + 1) = Val(value)
                ElseIf Len(value) > 0 Then
                    data(outputRow, c + 1) = "'" & value
                End If
            Next c
        End If
    Next r

    Set ws = ResultsSheet()
    Application.ScreenUpdating = False
    ws.Cells.Clear
    ws.Range("A1").Value2 = "Imported " & Format$(Now, "yyyy-mm-dd hh:nn") & " from " & path
    ws.Range("A1").Font.Italic = True
    With ws.Range("A3").Resize(n, maxCols)
        .Value2 = data
        .rows(1).Font.Bold = True
        .Columns.AutoFit
    End With
    ws.Columns("A").ColumnWidth = 20
    ws.Activate
    ws.Range("A3").Select
    Application.ScreenUpdating = screenWasUpdating
    If Not silent Then MsgBox "Imported " & n & " rows into the Sim Results tab.", vbInformation, "Import Sim Results"
    Exit Sub
Failed:
    errorNumber = Err.Number
    errorText = Err.Description
    Application.ScreenUpdating = screenWasUpdating
    Err.Raise errorNumber, , errorText
End Sub

Private Function IsPlainNumber(ByVal value As String) As Boolean
    Dim i As Long, ch As String, dots As Long, digits As Long
    If Len(value) = 0 Or Len(value) > 15 Then Exit Function
    For i = 1 To Len(value)
        ch = Mid$(value, i, 1)
        Select Case ch
            Case "0" To "9": digits = digits + 1
            Case ".": dots = dots + 1
            Case "-": If i <> 1 Then Exit Function
            Case Else: Exit Function
        End Select
    Next i
    IsPlainNumber = (digits > 0 And dots <= 1)
End Function

Private Function ResultsSheet() As Worksheet
    On Error Resume Next
    Set ResultsSheet = ThisWorkbook.Worksheets(RESULTS_SHEET)
    On Error GoTo 0
    If ResultsSheet Is Nothing Then
        Set ResultsSheet = ThisWorkbook.Worksheets.Add(After:=ThisWorkbook.Worksheets(ThisWorkbook.Worksheets.Count))
        ResultsSheet.name = RESULTS_SHEET
    End If
End Function

' ---------- Tools tab ----------

Public Sub InstallToolButtons()
    Dim ws As Worksheet
    On Error Resume Next
    Set ws = ThisWorkbook.Worksheets(TOOLS_SHEET)
    On Error GoTo 0
    If ws Is Nothing Then
        Set ws = ThisWorkbook.Worksheets.Add(After:=ThisWorkbook.Worksheets(ThisWorkbook.Worksheets.Count))
        ws.name = TOOLS_SHEET
    End If
    If ws.Buttons.Count > 0 Then ws.Buttons.Delete
    ws.Cells.Clear
    ws.Range("A1").value = "Cash-Collect-Proto tools"
    ws.Range("A1").Font.Bold = True
    ws.Range("A1").Font.Size = 14
    AddButton ws, 3, "Export Math Config", "ExportMathConfig", _
        "Saves this workbook and writes math\cashcollect.config.json. A running prototype reloads by itself."
    AddButton ws, 6, "Import Sim Results", "ImportSimResults", _
        "Loads the latest simulation (reports\sim-latest.txt) into the Sim Results tab."
    AddButton ws, 9, "Import Other Results...", "ImportSimResultsFile", _
        "Pick an older report from the reports folder."
    ws.Range("A13").value = "In the project folder (double-click):"
    ws.Range("A13").Font.Bold = True
    ws.Range("A14").value = "Setup.bat - one time, after installing Node.js from nodejs.org"
    ws.Range("A15").value = "Play Prototype.bat - plays the game in your browser"
    ws.Range("A16").value = "Run Simulation.bat - simulates the exported math, then use Import Sim Results"
    ws.Range("A17").value = "Export Math Config.bat / Import Sim Results.bat - the same as the buttons, without macros"
    ws.Activate
End Sub

Private Sub AddButton(ws As Worksheet, ByVal row As Long, ByVal caption As String, ByVal macro As String, ByVal help As String)
    Dim cell As Range, b As Object
    Set cell = ws.Cells(row, 1)
    Set b = ws.Buttons.Add(cell.Left, cell.Top, 160, 30)
    b.caption = caption
    b.OnAction = macro
    ws.Cells(row, 4).value = help
End Sub

' ---------- Paths and files ----------

' The repository folder: the parent of the folder this workbook is in (math\).
Private Function RepoRoot() As String
    Dim wbDir As String
    wbDir = LocalPath(ThisWorkbook.path)
    If wbDir = "" Then Exit Function
    Dim separator As Long
    separator = InStrRev(wbDir, Application.PathSeparator)
    If separator = 0 Then Exit Function
    RepoRoot = Left$(wbDir, separator - 1)
    If Dir(RepoRoot & "\package.json") = "" Then
        MsgBox "This workbook must be in the project's math folder (couldn't find package.json in " & RepoRoot & ").", _
               vbExclamation, "Cash-Collect-Proto tools"
        RepoRoot = ""
    End If
End Function

' Excel reports OneDrive-synced files as https:// addresses. Map them back to the local folder.
Private Function LocalPath(ByVal p As String) As String
    Dim rest As String, roots As Variant, i As Long, candidate As String, k As Long
    If LCase$(Left$(p, 4)) <> "http" Then LocalPath = p: Exit Function
    rest = UrlDecode(p)
    k = InStr(1, rest, "/Documents/", vbTextCompare)
    If InStr(1, rest, "docs.live.net", vbTextCompare) > 0 Then
        ' https://d.docs.live.net/<id>/<path>
        rest = Mid$(rest, InStr(InStr(InStr(rest, "//") + 2, rest, "/") + 1, rest, "/") + 1)
    ElseIf k > 0 Then
        ' https://<tenant>-my.sharepoint.com/personal/<user>/Documents/<path>
        rest = Mid$(rest, k + Len("/Documents/"))
    End If
    rest = Replace(rest, "/", "\")
    roots = Array(Environ$("OneDrive"), Environ$("OneDriveConsumer"), Environ$("OneDriveCommercial"))
    For i = LBound(roots) To UBound(roots)
        If roots(i) <> "" Then
            candidate = roots(i) & "\" & rest
            If Len(Dir$(candidate, vbDirectory)) > 0 Then LocalPath = candidate: Exit Function
        End If
    Next i
    MsgBox "Couldn't find the local folder for this OneDrive file:" & vbCrLf & p & vbCrLf & vbCrLf & _
           "Move the project folder out of OneDrive (for example to C:\work\Cash-Collect-Proto) and try again.", _
           vbExclamation, "Cash-Collect-Proto tools"
    LocalPath = ""
End Function

Private Function UrlDecode(ByVal s As String) As String
    Dim i As Long, out As String
    i = 1
    Do While i <= Len(s)
        If Mid$(s, i, 1) = "%" And i + 2 <= Len(s) Then
            out = out & Chr$(CLng("&H" & Mid$(s, i + 1, 2)))
            i = i + 3
        Else
            out = out & Mid$(s, i, 1)
            i = i + 1
        End If
    Loop
    UrlDecode = out
End Function

Private Function ReadText(ByVal path As String) As String
    Dim st As Object
    If Dir(path) = "" Then Exit Function
    Set st = CreateObject("ADODB.Stream")
    st.Type = 2
    st.Charset = "utf-8"
    st.Open
    st.LoadFromFile path
    ReadText = st.ReadText
    st.Close
End Function

' Workbook export. Keep these table shapes and checks in step with
' tools/export-config.ts and src/engine/config.ts.
Private Function FindMathSheet(ByVal problems As Collection) As Worksheet
    Dim ws As Worksheet, matches As Long, c As Long
    For Each ws In ThisWorkbook.Worksheets
        For c = 1 To LastHeader(ws)
            If HeaderMatches(ws.Cells(1, c).Value2, "Symbols") Then
                matches = matches + 1
                Set FindMathSheet = ws
                Exit For
            End If
        Next c
    Next ws
    If matches <> 1 Then
        problems.Add "Expected exactly one sheet with a Symbols header in row 1."
        Set FindMathSheet = Nothing
    End If
End Function

Private Function LastHeader(ByVal ws As Worksheet) As Long
    LastHeader = ws.Cells(1, ws.Columns.Count).End(xlToLeft).Column
End Function

Private Function HeaderMatches(ByVal value As Variant, ByVal header As String) As Boolean
    If VarType(value) = vbString Then HeaderMatches = (Trim$(value) = header)
End Function

Private Function HeaderCol(ByVal ws As Worksheet, ByVal header As String, ByVal problems As Collection, _
                           Optional ByVal required As Boolean = True) As Long
    Dim c As Long, matches As Long
    For c = 1 To LastHeader(ws)
        If HeaderMatches(ws.Cells(1, c).Value2, header) Then
            matches = matches + 1
            HeaderCol = c
        End If
    Next c
    If matches > 1 Or (required And matches = 0) Then
        problems.Add header & ": expected one header in row 1, found " & matches & "."
        HeaderCol = 0
    End If
End Function

Private Function ReadRows(ByVal ws As Worksheet, ByVal firstCol As Long, ByVal width As Long, _
                          ByVal problems As Collection) As Collection
    Dim r As Long, c As Long, values As Variant, value As Variant
    Set ReadRows = New Collection
    If firstCol = 0 Then Exit Function
    If firstCol + width - 1 > ws.Columns.Count Then
        problems.Add "Table in column " & firstCol & " extends past the worksheet."
        Exit Function
    End If
    For r = 2 To ws.rows.Count
        value = ws.Cells(r, firstCol).Value2
        If IsEmpty(value) Then Exit For
        If VarType(value) = vbString Then
            If Len(value) = 0 Then Exit For
        End If
        ReDim values(0 To width - 1)
        For c = 0 To width - 1
            value = ws.Cells(r, firstCol + c).Value2
            Select Case VarType(value)
                Case vbEmpty
                Case vbString
                    If Len(value) > 0 Then values(c) = Trim$(value)
                Case vbDouble
                    values(c) = value
                Case Else
                    problems.Add ws.Cells(r, firstCol + c).Address(False, False) & ": expected text, a number, or a blank."
            End Select
        Next c
        ReadRows.Add values
    Next r
End Function

Private Function ReadTable(ByVal ws As Worksheet, ByVal header As String, ByVal width As Long, _
                           ByVal problems As Collection) As Collection
    Set ReadTable = ReadRows(ws, HeaderCol(ws, header, problems), width, problems)
End Function

Private Function BuildConfig(ByVal ws As Worksheet, ByVal problems As Collection) As String
    If ws Is Nothing Then Exit Function
    Dim tables As Object, settings As Object, strips As Object, reels As Collection
    Dim i As Long, reelStop As Long, header As String, col As Long, row As Variant
    Set tables = CreateObject("Scripting.Dictionary")
    Set strips = CreateObject("Scripting.Dictionary")
    Set settings = CreateObject("Scripting.Dictionary")
    Set reels = New Collection
    tables.Add "Symbols", ReadTable(ws, "Symbols", 1, problems)
    tables.Add "Pays", ReadTable(ws, "Pays", 4, problems)
    tables.Add "Lines", ReadTable(ws, "Lines", 6, problems)
    tables.Add "Gem Color", ReadTable(ws, "Gem Color", 2, problems)
    tables.Add "Pot Trigger", ReadTable(ws, "Pot Trigger", 3, problems)
    tables.Add "MBPay Base", ReadTable(ws, "MBPay Base", 2, problems)
    tables.Add "MBPay Bonus", ReadTable(ws, "MBPay Bonus", 2, problems)
    tables.Add "Coin Pay", ReadTable(ws, "Coin Pay", 2, problems)
    tables.Add "CC Power Up", ReadTable(ws, "CC Power Up", 3, problems)
    tables.Add "Spin Coin", ReadTable(ws, "Spin Coin", 2, problems)
    tables.Add "Spin Coin Award", ReadTable(ws, "Spin Coin Award", 2, problems)
    tables.Add "Double Chance", ReadTable(ws, "Double Chance", 3, problems)
    tables.Add "Throw Chance", ReadTable(ws, "Throw Chance", 2, problems)
    tables.Add "Throw Count", ReadTable(ws, "Throw Count", 2, problems)
    tables.Add "Jackpot", ReadTable(ws, "Jackpot", 4, problems)
    For Each row In ReadTable(ws, "Setting", 2, problems)
        settings(CellText(row(0))) = row(1)
    Next row
    reelStop = HeaderCol(ws, "ReelStop", problems)
    If reelStop <> 0 Then
        For i = 1 To 5
            reels.Add ReadRows(ws, reelStop + i, 1, problems)
        Next i
    End If
    For i = 2 To 5
        header = "CC Strip " & i & "x" & i
        col = HeaderCol(ws, header, problems, False)
        If col <> 0 Then strips.Add CStr(i), ReadRows(ws, col, 1, problems)
    Next i
    ValidateConfig tables, reels, strips, settings, problems
    If problems.Count > 0 Then Exit Function

    Dim parts As Collection, objects As Collection, key As Variant, rows As Collection
    Set parts = New Collection
    parts.Add Field("symbols", ColumnJson(tables("Symbols")))
    Set objects = New Collection
    For Each row In tables("Pays")
        objects.Add "{" & Field("symbol", JsonString(CellText(row(0)))) & "," & _
                    Field("pays", NumberArray(row, 1)) & "}"
    Next row
    parts.Add Field("pays", "[" & JoinParts(objects) & "]")
    Set objects = New Collection
    For Each row In tables("Lines")
        objects.Add NumberArray(row, 1)
    Next row
    parts.Add Field("lines", "[" & JoinParts(objects) & "]")
    Set objects = New Collection
    For Each rows In reels
        objects.Add ColumnJson(rows)
    Next rows
    parts.Add Field("baseReels", "[" & JoinParts(objects) & "]")
    parts.Add Field("gemColors", TableJson(tables("Gem Color"), "name weight", "sn"))
    parts.Add Field("potTrigger", TableJson(tables("Pot Trigger"), "count yes no", "nnn"))
    parts.Add Field("mbBase", TableJson(tables("MBPay Base"), "entry weight", "vn"))
    parts.Add Field("mbBonus", TableJson(tables("MBPay Bonus"), "entry weight", "vn"))
    parts.Add Field("coinPay", TableJson(tables("Coin Pay"), "credits weight", "nn"))
    Set objects = New Collection
    For Each key In strips.Keys
        objects.Add Field(CStr(key), ColumnJson(strips(key)))
    Next key
    parts.Add Field("ccStrips", "{" & JoinParts(objects) & "}")
    parts.Add Field("powerUps", TableJson(tables("CC Power Up"), "gems size spins", "nnn"))
    parts.Add Field("spinCoin", TableJson(tables("Spin Coin"), "outcome weight", "sn"))
    parts.Add Field("spinCoinAward", TableJson(tables("Spin Coin Award"), "spins weight", "nn"))
    parts.Add Field("doubleChance", TableJson(tables("Double Chance"), "kind yes no", "snn"))
    parts.Add Field("throwChance", TableJson(tables("Throw Chance"), "outcome weight", "sn"))
    parts.Add Field("throwCount", TableJson(tables("Throw Count"), "count weight", "nn"))
    parts.Add Field("jackpots", TableJson(tables("Jackpot"), "name reset incrementPct type", "snns"))
    Set objects = New Collection
    For Each key In settings.Keys
        objects.Add Field(CStr(key), JsonNumber(settings(key)))
    Next key
    parts.Add Field("settings", "{" & JoinParts(objects) & "}")
    BuildConfig = JoinParts(parts, "," & vbLf)
End Function

Private Function CellText(ByVal value As Variant) As String
    If IsEmpty(value) Then
        CellText = "null"
    ElseIf VarType(value) = vbDouble Then
        CellText = JsonNumber(value)
    Else
        CellText = CStr(value)
    End If
End Function

Private Function JsonNumber(ByVal value As Variant) As String
    If VarType(value) = vbDouble Then
        JsonNumber = Trim$(Str$(value))
        If Left$(JsonNumber, 1) = "." Then JsonNumber = "0" & JsonNumber
        If Left$(JsonNumber, 2) = "-." Then JsonNumber = "-0" & Mid$(JsonNumber, 2)
    Else
        JsonNumber = "null"
    End If
End Function

Private Function JsonString(ByVal value As String) As String
    Dim i As Long, ch As String, code As Long
    For i = 1 To Len(value)
        ch = Mid$(value, i, 1)
        code = AscW(ch) And &HFFFF&
        Select Case code
            Case 34, 92: JsonString = JsonString & Chr$(92) & ch
            Case 0 To 31, &HD800& To &HDFFF&
                JsonString = JsonString & "\u" & Right$("0000" & Hex$(code), 4)
            Case Else: JsonString = JsonString & ch
        End Select
    Next i
    JsonString = Chr$(34) & JsonString & Chr$(34)
End Function

Private Function JoinParts(ByVal parts As Collection, Optional ByVal delimiter As String = ",") As String
    If parts.Count = 0 Then Exit Function
    Dim items() As String, i As Long
    ReDim items(0 To parts.Count - 1)
    For i = 1 To parts.Count
        items(i - 1) = parts(i)
    Next i
    JoinParts = Join(items, delimiter)
End Function

Private Function Field(ByVal name As String, ByVal json As String) As String
    Field = JsonString(name) & ":" & json
End Function

Private Function ColumnJson(ByVal rows As Collection) As String
    Dim fields As New Collection, row As Variant
    For Each row In rows
        fields.Add JsonString(CellText(row(0)))
    Next row
    ColumnJson = "[" & JoinParts(fields) & "]"
End Function

Private Function NumberArray(ByVal row As Variant, ByVal first As Long) As String
    Dim fields As New Collection, i As Long
    For i = first To UBound(row)
        fields.Add JsonNumber(row(i))
    Next i
    NumberArray = "[" & JoinParts(fields) & "]"
End Function

Private Function TableJson(ByVal rows As Collection, ByVal fieldNames As String, ByVal types As String) As String
    Dim records As New Collection, fields As Collection, row As Variant, names() As String, i As Long
    names = Split(fieldNames, " ")
    For Each row In rows
        Set fields = New Collection
        For i = 0 To UBound(names)
            Select Case Mid$(types, i + 1, 1)
                Case "n": fields.Add Field(names(i), JsonNumber(row(i)))
                Case "s": fields.Add Field(names(i), JsonString(CellText(row(i))))
                Case "v"
                    If VarType(row(i)) = vbDouble Then
                        fields.Add Field(names(i), JsonNumber(row(i)))
                    Else
                        fields.Add Field(names(i), JsonString(CellText(row(i))))
                    End If
            End Select
        Next i
        records.Add "{" & JoinParts(fields) & "}"
    Next row
    TableJson = "[" & JoinParts(records) & "]"
End Function


Private Sub ValidateConfig(ByVal tables As Object, ByVal reels As Collection, ByVal strips As Object, _
                           ByVal settings As Object, ByVal problems As Collection)
    Dim symbols As Object, paysSeen As Object, linesSeen As Object, jackpots As Object, potCounts As Object
    Dim row As Variant, key As Variant, name As String, label As String, pattern As String
    Dim rows As Collection, i As Long, j As Long, hasCollector As Boolean, hasGem As Boolean
    Set symbols = CreateObject("Scripting.Dictionary")
    Set paysSeen = CreateObject("Scripting.Dictionary")
    Set linesSeen = CreateObject("Scripting.Dictionary")
    Set jackpots = CreateObject("Scripting.Dictionary")
    Set potCounts = CreateObject("Scripting.Dictionary")
    For Each row In tables("Symbols")
        name = CellText(row(0))
        AddUnique symbols, name, "Symbols: duplicate " & name, problems
    Next row
    For Each key In Array("WW", "CL", "MB")
        If Not symbols.Exists(key) Then problems.Add "Symbols: required symbol " & key & " missing."
    Next key
    For Each key In Array("Bet", "Lines", "Denomination Cents", "CC Start Spins", "CC Start Size")
        If Not Whole(settings(key), 1) Then problems.Add "Setting " & key & " must be a positive integer."
    Next key

    For Each row In tables("Pays")
        name = CellText(row(0))
        If Not symbols.Exists(name) Then problems.Add "Pays: unknown symbol " & name & "."
        AddUnique paysSeen, name, "Pays: duplicate row for " & name, problems
        For i = 1 To 3
            If Not Whole(row(i), 0) Then
                problems.Add "Pays " & name & ": " & i + 2 & "-of-a-kind pay must be a non-negative integer."
            ElseIf name = "WW" Or name = "CL" Or name = "MB" Then
                If row(i) > 0 Then problems.Add "Pays: " & name & " cannot have line pays."
            End If
        Next i
    Next row
    For Each key In symbols.Keys
        If Not paysSeen.Exists(key) Then problems.Add "Pays: no row for " & key & "."
    Next key

    Set rows = tables("Lines")
    If Whole(settings("Lines"), 1) Then
        If rows.Count <> settings("Lines") Then problems.Add "Lines: table count must equal the Lines setting."
    End If
    j = 0
    For Each row In rows
        j = j + 1
        For i = 1 To 5
            If Not Whole(row(i), 0, 2) Then
                problems.Add "Lines: line " & j & " must have five row indices in 0..2."
                Exit For
            End If
        Next i
        pattern = NumberArray(row, 1)
        AddUnique linesSeen, pattern, "Lines: line " & j & " duplicates an earlier line", problems
    Next row

    i = 0
    For Each rows In reels
        i = i + 1
        If rows.Count < 3 Then problems.Add "Reel" & i & ": needs at least 3 stops."
        j = 0
        For Each row In rows
            j = j + 1
            name = CellText(row(0))
            label = "Reel" & i & " stop " & j
            If Not symbols.Exists(name) Then problems.Add label & ": unknown symbol " & name & "."
            If name = "CL" Then
                If i = 1 Then
                    hasCollector = True
                Else
                    problems.Add label & ": CL may appear on Reel1 only."
                End If
            End If
            If name = "MB" Then hasGem = True
        Next row
    Next rows
    If Not hasCollector Then problems.Add "Reel1: contains no CL."
    If Not hasGem Then problems.Add "Base reels: contain no MB."

    Dim increment As Double, bet As Variant, kind As String
    bet = settings("Bet")
    For Each row In tables("Jackpot")
        name = CellText(row(0))
        kind = CellText(row(3))
        label = "Jackpot " & name
        AddUnique jackpots, name, label & ": duplicate row", problems
        If Not Whole(row(1), 1) Then problems.Add label & ": reset must be a positive integer."
        If kind <> "Static" And kind <> "Progressive" Then problems.Add label & ": type must be Static or Progressive."
        If VarType(row(2)) <> vbDouble Then
            problems.Add label & ": increment % must be a non-negative number."
        ElseIf row(2) < 0 Then
            problems.Add label & ": increment % must be a non-negative number."
        Else
            If Whole(bet, 1) Then
                increment = bet * row(2)
                If Abs(increment - Round(increment)) > 0.000000001 Then
                    problems.Add label & ": increment must be a whole centicredit."
                End If
            End If
            If kind = "Static" And row(2) <> 0 Then problems.Add label & ": static jackpots cannot have an increment."
        End If
    Next row
    For Each key In Array("Major", "Grand")
        If Not jackpots.Exists(key) Then problems.Add "Jackpot: " & key & " missing."
    Next key
    ValidateWeighted tables("MBPay Base"), "MBPay Base", "prize", jackpots, problems
    ValidateWeighted tables("MBPay Bonus"), "MBPay Bonus", "bonus prize", jackpots, problems
    ValidateWeighted tables("Coin Pay"), "Coin Pay", "credits", jackpots, problems
    ValidateWeighted tables("Spin Coin Award"), "Spin Coin Award", "spins", jackpots, problems
    ValidateWeighted tables("Throw Count"), "Throw Count", "count", jackpots, problems

    Dim colors As Object, total As Double
    Set colors = CreateObject("Scripting.Dictionary")
    For Each row In tables("Gem Color")
        name = CellText(row(0))
        Select Case name
            Case "Green", "Blue", "Red", "Tri"
                If Not colors.Exists(name) Then
                    colors.Add name, True
                    total = total + CheckWeight(row(1), "Gem Color " & name, problems)
                End If
            Case Else: problems.Add "Gem Color: unknown colour " & name & "."
        End Select
    Next row
    For Each key In Array("Green", "Blue", "Red", "Tri")
        If Not colors.Exists(key) Then problems.Add "Gem Color: no row for " & key & "."
    Next key
    If total >= 2147483648# Then problems.Add "Gem Color: weight total must be below 2^31."

    For Each row In tables("Pot Trigger")
        If Whole(row(0), 1, 15) Then
            name = CellText(row(0))
            AddUnique potCounts, name, "Pot Trigger: duplicate row for " & name, problems
            CheckChance row(1), row(2), "Pot Trigger " & name, problems
        Else
            problems.Add "Pot Trigger: count must be an integer in 1..15."
        End If
    Next row
    For i = 1 To 15
        If Not potCounts.Exists(CStr(i)) Then problems.Add "Pot Trigger: no row for " & i & " gems."
    Next i

    Dim startSize As Variant, prevGems As Variant, prevSize As Variant
    startSize = settings("CC Start Size")
    prevGems = 0#
    prevSize = startSize
    If Whole(startSize, 1) Then
        If startSize > 5 Then
            problems.Add "Setting CC Start Size must be at most 5."
        Else
            For i = CLng(startSize) To 5
                name = "CC Strip " & i & "x" & i
                If strips.Exists(CStr(i)) Then
                    Set rows = strips(CStr(i))
                    If rows.Count = 0 Then problems.Add name & ": missing or empty."
                    j = 0
                    For Each row In rows
                        j = j + 1
                        Select Case CellText(row(0))
                            Case "BL", "MB1", "MB2"
                            Case Else: problems.Add name & " stop " & j & ": must be MB1, MB2 or BL."
                        End Select
                    Next row
                Else
                    problems.Add name & ": missing or empty."
                End If
            Next i
        End If
    End If
    j = 0
    For Each row In tables("CC Power Up")
        j = j + 1
        label = "CC Power Up row " & j
        If Not Whole(row(0), 1) Then
            problems.Add label & ": gem thresholds must be positive and increasing."
        ElseIf VarType(prevGems) = vbDouble Then
            If row(0) <= prevGems Then problems.Add label & ": gem thresholds must be positive and increasing."
        End If
        If Not Whole(row(1), 1) Then
            problems.Add label & ": each power-up must grow the collector by one."
        ElseIf VarType(prevSize) = vbDouble Then
            If row(1) <> prevSize + 1 Then problems.Add label & ": each power-up must grow the collector by one."
        End If
        If Not Whole(row(2), 0) Then problems.Add label & ": spins must be a non-negative integer."
        prevGems = row(0)
        prevSize = row(1)
    Next row
    If Not Whole(prevSize, 5, 5) Then problems.Add "CC Power Up: the last size must be 5x5."

    CheckModifier tables("Spin Coin"), "Spin Coin", "Yes", "No", False, problems
    CheckModifier tables("Throw Chance"), "Throw Chance", "Yes", "No", False, problems
    CheckModifier tables("Double Chance"), "Double Chance", "Gem", "Coin", True, problems
End Sub

Private Function Whole(ByVal value As Variant, ByVal minimum As Double, _
                       Optional ByVal maximum As Double = 1.79769313486231E+308) As Boolean
    If VarType(value) <> vbDouble Then Exit Function
    If value < minimum Or value > maximum Then Exit Function
    Whole = (Fix(value) = value)
End Function

Private Sub AddUnique(ByVal entries As Object, ByVal key As String, ByVal message As String, ByVal problems As Collection)
    If entries.Exists(key) Then
        problems.Add message & "."
    Else
        entries.Add key, True
    End If
End Sub

Private Function CheckWeight(ByVal value As Variant, ByVal label As String, ByVal problems As Collection) As Double
    If Not Whole(value, 1) Then
        problems.Add label & ": weight must be a positive integer."
    Else
        CheckWeight = value
    End If
End Function

Private Sub ValidateWeighted(ByVal rows As Collection, ByVal label As String, ByVal kind As String, _
                             ByVal jackpots As Object, ByVal problems As Collection)
    Dim row As Variant, i As Long, total As Double, rowLabel As String, name As String, unit As String
    unit = kind
    If kind = "prize" Or kind = "bonus prize" Then unit = "credits"
    If rows.Count = 0 Then problems.Add label & ": table is empty."
    For Each row In rows
        i = i + 1
        rowLabel = label & " row " & i
        total = total + CheckWeight(row(1), rowLabel, problems)
        If (kind = "prize" Or kind = "bonus prize") And VarType(row(0)) <> vbDouble Then
            name = CellText(row(0))
            If Not jackpots.Exists(name) Then
                problems.Add rowLabel & ": unknown jackpot " & name & "."
            ElseIf kind = "bonus prize" And (name = "Major" Or name = "Grand") Then
                problems.Add rowLabel & ": " & name & " is only available in the base game."
            End If
        ElseIf Not Whole(row(0), 1) Then
            problems.Add rowLabel & ": " & unit & " must be a positive integer."
        End If
    Next row
    If total >= 2147483648# Then problems.Add label & ": weight total must be below 2^31."
End Sub

Private Sub CheckChance(ByVal yes As Variant, ByVal no As Variant, ByVal label As String, ByVal problems As Collection)
    If Whole(yes, 0) And Whole(no, 0) Then
        If yes > 0 Or no > 0 Then Exit Sub
    End If
    problems.Add label & ": needs non-negative integer weights with a positive total."
End Sub

Private Sub CheckModifier(ByVal rows As Collection, ByVal label As String, ByVal first As String, _
                          ByVal second As String, ByVal paired As Boolean, ByVal problems As Collection)
    Dim row As Variant, firstRow As Variant, secondRow As Variant
    For Each row In rows
        If CellText(row(0)) = first And IsEmpty(firstRow) Then firstRow = row
        If CellText(row(0)) = second And IsEmpty(secondRow) Then secondRow = row
    Next row
    If rows.Count <> 2 Or IsEmpty(firstRow) Or IsEmpty(secondRow) Then
        problems.Add label & ": needs exactly a " & first & " row and a " & second & " row."
        Exit Sub
    End If
    If paired Then
        CheckChance firstRow(1), firstRow(2), label & " " & first, problems
        CheckChance secondRow(1), secondRow(2), label & " " & second, problems
    Else
        CheckChance firstRow(1), secondRow(1), label, problems
    End If
End Sub

Private Sub WriteConfig(ByVal path As String, ByVal json As String)
    Dim textStream As Object, bytes As Object
    Set textStream = CreateObject("ADODB.Stream")
    textStream.Type = 2
    textStream.Charset = "utf-8"
    textStream.Open
    textStream.WriteText json
    textStream.Position = 0
    textStream.Type = 1
    textStream.Position = 3  ' Skip the UTF-8 byte-order mark.
    Set bytes = CreateObject("ADODB.Stream")
    bytes.Type = 1
    bytes.Open
    textStream.CopyTo bytes
    bytes.SaveToFile path, 2
    bytes.Close
    textStream.Close
End Sub

' SHA-256 of the saved workbook, matching the command-line export provenance.
' Use VBA arithmetic so the macro needs no external process or Windows API.
Private Function WorkbookHash(ByVal path As String) As String
    Dim data() As Byte, fileNumber As Integer, isOpen As Boolean
    Dim errorNumber As Long, errorText As String
    On Error GoTo Failed
    fileNumber = FreeFile
    Open path For Binary Access Read Shared As #fileNumber
    isOpen = True
    ReDim data(0 To LOF(fileNumber) - 1)
    Get #fileNumber, , data
    Close #fileNumber
    isOpen = False

    Dim initial As Variant, constants As Variant
    initial = Array(&H6A09E667, &HBB67AE85, &H3C6EF372, &HA54FF53A, &H510E527F, &H9B05688C, &H1F83D9AB, &H5BE0CD19)
    constants = Array(&H428A2F98, &H71374491, &HB5C0FBCF, &HE9B5DBA5, &H3956C25B, &H59F111F1, &H923F82A4, &HAB1C5ED5, _
                      &HD807AA98, &H12835B01, &H243185BE, &H550C7DC3, &H72BE5D74, &H80DEB1FE, &H9BDC06A7, &HC19BF174, _
                      &HE49B69C1, &HEFBE4786, &HFC19DC6, &H240CA1CC, &H2DE92C6F, &H4A7484AA, &H5CB0A9DC, &H76F988DA, _
                      &H983E5152, &HA831C66D, &HB00327C8, &HBF597FC7, &HC6E00BF3, &HD5A79147, &H6CA6351, &H14292967, _
                      &H27B70A85, &H2E1B2138, &H4D2C6DFC, &H53380D13, &H650A7354, &H766A0ABB, &H81C2C92E, &H92722C85, _
                      &HA2BFE8A1, &HA81A664B, &HC24B8B70, &HC76C51A3, &HD192E819, &HD6990624, &HF40E3585, &H106AA070, _
                      &H19A4C116, &H1E376C08, &H2748774C, &H34B0BCB5, &H391C0CB3, &H4ED8AA4A, &H5B9CCA4F, &H682E6FF3, _
                      &H748F82EE, &H78A5636F, &H84C87814, &H8CC70208, &H90BEFFFA, &HA4506CEB, &HBEF9A3F7, &HC67178F2)
    Dim h(0 To 7) As Long, k(0 To 63) As Long, w(0 To 63) As Long
    Dim octets As Long, padded As Long, bitLength As Double, offset As Long, i As Long
    For i = 0 To 7
        h(i) = initial(i)
    Next i
    For i = 0 To 63
        k(i) = constants(i)
    Next i
    octets = UBound(data) + 1
    padded = ((octets + 8) \ 64 + 1) * 64
    ReDim Preserve data(0 To padded - 1)
    data(octets) = 128
    bitLength = 8# * octets
    For i = 1 To 8
        data(padded - i) = bitLength - 256# * Fix(bitLength / 256#)
        bitLength = Fix(bitLength / 256#)
    Next i

    Dim a As Long, b As Long, c As Long, d As Long, e As Long, f As Long, g As Long, last As Long
    Dim s0 As Long, s1 As Long, t1 As Long, t2 As Long, pos As Long
    For offset = 0 To padded - 1 Step 64
        For i = 0 To 15
            pos = offset + i * 4
            w(i) = SignedWord(data(pos) * 16777216# + data(pos + 1) * 65536# + data(pos + 2) * 256# + data(pos + 3))
        Next i
        For i = 16 To 63
            s0 = RotateRight(w(i - 15), 7) Xor RotateRight(w(i - 15), 18) Xor ShiftRight(w(i - 15), 3)
            s1 = RotateRight(w(i - 2), 17) Xor RotateRight(w(i - 2), 19) Xor ShiftRight(w(i - 2), 10)
            w(i) = SignedWord(UnsignedWord(w(i - 16)) + UnsignedWord(s0) + UnsignedWord(w(i - 7)) + UnsignedWord(s1))
        Next i

        a = h(0): b = h(1): c = h(2): d = h(3)
        e = h(4): f = h(5): g = h(6): last = h(7)
        For i = 0 To 63
            s1 = RotateRight(e, 6) Xor RotateRight(e, 11) Xor RotateRight(e, 25)
            t1 = SignedWord(UnsignedWord(last) + UnsignedWord(s1) + UnsignedWord((e And f) Xor ((Not e) And g)) + _
                            UnsignedWord(k(i)) + UnsignedWord(w(i)))
            s0 = RotateRight(a, 2) Xor RotateRight(a, 13) Xor RotateRight(a, 22)
            t2 = SignedWord(UnsignedWord(s0) + UnsignedWord((a And b) Xor (a And c) Xor (b And c)))
            last = g: g = f: f = e
            e = SignedWord(UnsignedWord(d) + UnsignedWord(t1))
            d = c: c = b: b = a
            a = SignedWord(UnsignedWord(t1) + UnsignedWord(t2))
        Next i
        h(0) = SignedWord(UnsignedWord(h(0)) + UnsignedWord(a))
        h(1) = SignedWord(UnsignedWord(h(1)) + UnsignedWord(b))
        h(2) = SignedWord(UnsignedWord(h(2)) + UnsignedWord(c))
        h(3) = SignedWord(UnsignedWord(h(3)) + UnsignedWord(d))
        h(4) = SignedWord(UnsignedWord(h(4)) + UnsignedWord(e))
        h(5) = SignedWord(UnsignedWord(h(5)) + UnsignedWord(f))
        h(6) = SignedWord(UnsignedWord(h(6)) + UnsignedWord(g))
        h(7) = SignedWord(UnsignedWord(h(7)) + UnsignedWord(last))
    Next offset
    For i = 0 To 7
        WorkbookHash = WorkbookHash & LCase$(Right$("00000000" & Hex$(h(i)), 8))
    Next i
    Exit Function
Failed:
    errorNumber = Err.Number
    errorText = Err.Description
    If isOpen Then Close #fileNumber
    Err.Raise errorNumber, , "Could not fingerprint the saved workbook: " & errorText
End Function

Private Function SignedWord(ByVal value As Double) As Long
    value = value - 4294967296# * Fix(value / 4294967296#)
    If value >= 2147483648# Then value = value - 4294967296#
    SignedWord = CLng(value)
End Function

Private Function UnsignedWord(ByVal value As Long) As Double
    UnsignedWord = value
    If value < 0 Then UnsignedWord = UnsignedWord + 4294967296#
End Function

Private Function ShiftRight(ByVal word As Long, ByVal bits As Long) As Long
    ShiftRight = CLng(Fix(UnsignedWord(word) / (2# ^ bits)))
End Function

Private Function RotateRight(ByVal word As Long, ByVal bits As Long) As Long
    Dim divisor As Double, value As Double, high As Double
    divisor = 2# ^ bits
    value = UnsignedWord(word)
    high = Fix(value / divisor)
    RotateRight = SignedWord(high + (value - high * divisor) * (4294967296# / divisor))
End Function
