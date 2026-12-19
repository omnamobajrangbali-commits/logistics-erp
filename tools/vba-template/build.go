package main

import (
    "fmt"
    "os"
    "strings"

    "github.com/kay-ws/ovba-writer/vbaproject"
)

const macroBody = "Option Explicit\n\nPrivate Function NormalizeText(ByVal val As Variant) As String\n    Dim s As String\n    s = LCase$(Trim$(CStr(val)))\n    Do While InStr(s, \"  \") > 0\n        s = Replace(s, \"  \", \" \")\n    Loop\n    NormalizeText = s\nEnd Function\n\nPrivate Function NormalizePhone10(ByVal val As Variant) As String\n    Dim s As String, digits As String\n    Dim i As Long, ch As String\n    s = CStr(val)\n    For i = 1 To Len(s)\n        ch = Mid$(s, i, 1)\n        If ch >= \"0\" And ch <= \"9\" Then digits = digits & ch\n    Next i\n    If Len(digits) >= 10 Then\n        NormalizePhone10 = Right$(digits, 10)\n    Else\n        NormalizePhone10 = digits\n    End If\nEnd Function\n\nPublic Sub CheckDuplicates()\n    Dim ws As Worksheet\n    Dim lastRow As Long, r As Long\n    Dim dictComp As Object, dictPhone As Object, dictAddr As Object\n    Dim compKey As String, phoneKey As String, addrKey As String\n    Dim reasons As String, reportMsg As String\n    Dim dupCount As Long, firstRow As Long\n\n    Set ws = ActiveSheet\n    lastRow = ws.Cells(ws.Rows.Count, 2).End(xlUp).Row\n    If ws.Cells(ws.Rows.Count, 3).End(xlUp).Row > lastRow Then lastRow = ws.Cells(ws.Rows.Count, 3).End(xlUp).Row\n    If ws.Cells(ws.Rows.Count, 5).End(xlUp).Row > lastRow Then lastRow = ws.Cells(ws.Rows.Count, 5).End(xlUp).Row\n    If ws.Cells(ws.Rows.Count, 6).End(xlUp).Row > lastRow Then lastRow = ws.Cells(ws.Rows.Count, 6).End(xlUp).Row\n\n    If lastRow < 2 Then\n        MsgBox \"Koi lead row nahi mili check karne ke liye.\", vbInformation, \"Duplicate Check\"\n        Exit Sub\n    End If\n\n    ws.Range(\"A2:F\" & lastRow).Interior.ColorIndex = xlNone\n\n    Set dictComp = CreateObject(\"Scripting.Dictionary\")\n    Set dictPhone = CreateObject(\"Scripting.Dictionary\")\n    Set dictAddr = CreateObject(\"Scripting.Dictionary\")\n\n    ' A=Lead ID, B=Lead Source, C=Company Name, D=Contact Person (ignored alone), E=Contact Number, F=Address.\n    For r = 2 To lastRow\n        reasons = \"\"\n        compKey = NormalizeText(ws.Cells(r, 3).Value)\n        phoneKey = NormalizePhone10(ws.Cells(r, 5).Value)\n        addrKey = NormalizeText(ws.Cells(r, 6).Value)\n\n        If compKey <> \"\" Then\n            If dictComp.Exists(compKey) Then\n                firstRow = CLng(dictComp(compKey))\n                reasons = reasons & \"Company (Row \" & firstRow & \"), \"\n                ws.Range(\"A\" & firstRow & \":F\" & firstRow).Interior.Color = RGB(255, 224, 224)\n            Else\n                dictComp.Add compKey, r\n            End If\n        End If\n\n        If phoneKey <> \"\" Then\n            If dictPhone.Exists(phoneKey) Then\n                firstRow = CLng(dictPhone(phoneKey))\n                reasons = reasons & \"Phone (Row \" & firstRow & \"), \"\n                ws.Range(\"A\" & firstRow & \":F\" & firstRow).Interior.Color = RGB(255, 224, 224)\n            Else\n                dictPhone.Add phoneKey, r\n            End If\n        End If\n\n        If addrKey <> \"\" Then\n            If dictAddr.Exists(addrKey) Then\n                firstRow = CLng(dictAddr(addrKey))\n                reasons = reasons & \"Address (Row \" & firstRow & \"), \"\n                ws.Range(\"A\" & firstRow & \":F\" & firstRow).Interior.Color = RGB(255, 224, 224)\n            Else\n                dictAddr.Add addrKey, r\n            End If\n        End If\n\n        If reasons <> \"\" Then\n            dupCount = dupCount + 1\n            reasons = Left$(reasons, Len(reasons) - 2)\n            ws.Range(\"A\" & r & \":F\" & r).Interior.Color = RGB(255, 224, 224)\n            If dupCount <= 30 Then\n                reportMsg = reportMsg & \"Row \" & r & \": \" & reasons & vbCrLf\n            End If\n        End If\n    Next r\n\n    If dupCount = 0 Then\n        MsgBox \"Koi duplicate row nahi mili. Upload ke liye ready hai.\", vbInformation, \"Duplicate Check Passed\"\n    Else\n        MsgBox dupCount & \" duplicate row(s) mili. Matching rows red highlight kar di gayi hain:\" & vbCrLf & vbCrLf & reportMsg, vbExclamation, \"Duplicate Warning\"\n    End If\nEnd Sub\n"

func main() {
    if len(os.Args) != 3 {
        panic("usage: build-vba-project <input-bin> <output-bin>")
    }
    raw, err := os.ReadFile(os.Args[1])
    must(err)
    project, err := vbaproject.Read(raw)
    must(err)
    if project.Protection.IsProtected {
        panic("sample VBA project is protected; refusing to overwrite it")
    }

    target := -1
    for i := range project.Modules {
        if project.Modules[i].Type == vbaproject.ModuleStd &&
            strings.Contains(strings.ToLower(project.Modules[i].Source), "say_hello") {
            target = i
            break
        }
    }
    if target < 0 {
        for i := range project.Modules {
            if project.Modules[i].Type == vbaproject.ModuleStd {
                target = i
                break
            }
        }
    }
    if target < 0 {
        panic("sample VBA project contains no editable standard module")
    }

    moduleName := project.Modules[target].Name
    source := fmt.Sprintf("Attribute VB_Name = \\"%s\\"\\r\\n%s", moduleName, macroBody)
    project.Modules[target].Source = source

    output, err := vbaproject.Write(project)
    must(err)
    must(os.WriteFile(os.Args[2], output, 0644))

    check, err := vbaproject.Read(output)
    must(err)
    found := false
    for _, module := range check.Modules {
        if strings.Contains(module.Source, "Public Sub CheckDuplicates()") &&
            strings.Contains(module.Source, "NormalizePhone10") {
            found = true
        }
    }
    if !found {
        panic("generated VBA project did not retain CheckDuplicates source")
    }
    fmt.Printf("VBA project rebuilt: module=%s bytes=%d; CheckDuplicates source verified\n", moduleName, len(output))
}

func must(err error) {
    if err != nil { panic(err) }
}
