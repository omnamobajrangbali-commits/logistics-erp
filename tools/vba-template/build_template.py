#!/usr/bin/env python3
import os
import tempfile
import zipfile
import xlsxwriter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
VBA_BIN = os.path.join(os.path.dirname(__file__), "vbaProject.bin")
OUTPUT_DIR = os.path.join(ROOT, "public", "templates")
OUTPUT = os.path.join(OUTPUT_DIR, "RAJA_ERP_Lead_Import_Template.xlsm")
HEADERS = [
    "Lead ID (Auto)",
    "Lead Source",
    "Company Name",
    "Contact Person Name",
    "Contact Person Contact Number",
    "Address",
]

os.makedirs(OUTPUT_DIR, exist_ok=True)
with open(VBA_BIN, "rb") as handle:
    vba = handle.read()
if not vba.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
    raise SystemExit("vbaProject.bin is not a valid OLE compound document")

workbook = xlsxwriter.Workbook(OUTPUT)
workbook.add_vba_project(VBA_BIN)
sheet = workbook.add_worksheet("Lead Import")
sheet.hide_gridlines(2)
sheet.freeze_panes(1, 0)
sheet.set_default_row(22)
sheet.set_column("A:A", 18)
sheet.set_column("B:B", 22)
sheet.set_column("C:C", 34)
sheet.set_column("D:D", 28)
sheet.set_column("E:E", 27)
sheet.set_column("F:F", 48)
sheet.set_column("G:G", 3)
sheet.set_column("H:H", 24)
header = workbook.add_format({
    "bold": True, "font_color": "#FFFFFF", "bg_color": "#102A56",
    "border": 1, "border_color": "#FFFFFF", "text_wrap": True,
    "valign": "vcenter", "align": "center"
})
instruction = workbook.add_format({
    "bold": True, "font_color": "#0F172A", "bg_color": "#E8EEF6",
    "text_wrap": True, "valign": "vcenter"
})
body = workbook.add_format({"font_color": "#0F172A", "bg_color": "#FFFFFF", "border": 1, "border_color": "#D8E1EC"})
sheet.set_row(0, 34)
sheet.write_row(0, 0, HEADERS, header)
sheet.autofilter("A1:F501")
sheet.insert_button("H2", {
    "macro": "CheckDuplicates",
    "caption": "CHECK DUPLICATES",
    "width": 174,
    "height": 42,
    "description": "Run exact company, last-10-digit phone and address duplicate check"
})
sheet.merge_range("H5:K7", "1. Enter lead details from row 2.\n2. Click CHECK DUPLICATES.\n3. Red rows are exact duplicates.\n4. Contact Person alone is ignored.", instruction)
for row in range(1, 501):
    for col in range(6):
        sheet.write_blank(row, col, None, body)
sheet.set_landscape()
sheet.fit_to_pages(1, 0)
sheet.set_margins(0.25, 0.25, 0.5, 0.5)
workbook.close()

# Style the embedded Excel form button blue with a white, bold label.
fd, temp_path = tempfile.mkstemp(suffix=".xlsm", dir=OUTPUT_DIR)
os.close(fd)
with zipfile.ZipFile(OUTPUT, "r") as source, zipfile.ZipFile(temp_path, "w", zipfile.ZIP_DEFLATED) as target:
    for item in source.infolist():
        data = source.read(item.filename)
        if item.filename.startswith("xl/drawings/vmlDrawing") and item.filename.endswith(".vml"):
            xml = data.decode("utf-8")
            xml = xml.replace('fillcolor="buttonFace [67]"', 'fillcolor="#1769D2"')
            xml = xml.replace('color2="buttonFace [67]"', 'color2="#1769D2"')
            xml = xml.replace('strokecolor="windowText [64]"', 'strokecolor="#0F172A"')
            xml = xml.replace('color="#000000">CHECK DUPLICATES</font>', 'color="#FFFFFF"><b>CHECK DUPLICATES</b></font>')
            data = xml.encode("utf-8")
        target.writestr(item, data)
os.replace(temp_path, OUTPUT)

with zipfile.ZipFile(OUTPUT, "r") as archive:
    names = set(archive.namelist())
    required = {"xl/vbaProject.bin", "xl/worksheets/sheet1.xml", "[Content_Types].xml"}
    missing = required - names
    if missing:
        raise SystemExit("Missing XLSM parts: " + ", ".join(sorted(missing)))
    if not any(n.startswith("xl/drawings/vmlDrawing") for n in names):
        raise SystemExit("Embedded form button drawing missing")
    bin_data = archive.read("xl/vbaProject.bin")
    if not bin_data.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
        raise SystemExit("Embedded VBA project is invalid")
    vml = next(archive.read(n).decode("utf-8") for n in names if n.startswith("xl/drawings/vmlDrawing") and n.endswith(".vml"))
    if "[0]!CheckDuplicates" not in vml or "CHECK DUPLICATES" not in vml:
        raise SystemExit("Button is not wired to CheckDuplicates")
    if 'fillcolor="#1769D2"' not in vml or 'color="#FFFFFF"' not in vml:
        raise SystemExit("Blue button / white label styling was not applied")
print(f"Created and verified genuine XLSM: {OUTPUT} ({os.path.getsize(OUTPUT)} bytes)")
