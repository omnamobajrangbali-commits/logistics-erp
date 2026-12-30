"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const ExcelJS = require("exceljs");

async function workbookBytes() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ERP Import");
  ws.addRow(["Vehicle Code", "Freight", "Status"]);
  ws.addRow(["TEST-001", 1000.5, "ACTIVE"]);
  ws.getCell("C2").dataValidation = { type: "list", allowBlank: false, formulae: ['"ACTIVE,INACTIVE"'] };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test("ExcelJS writes and reopens a workbook with numeric cells and dropdown validation", async () => {
  const data = await workbookBytes();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  const ws = wb.getWorksheet("ERP Import");
  assert.equal(ws.getCell("A2").value, "TEST-001");
  assert.equal(ws.getCell("B2").value, 1000.5);
  assert.equal(ws.getCell("C2").dataValidation.type, "list");
});

test("ExcelJS streaming reader handles the patched unzipper dependency", async () => {
  const data = await workbookBytes();
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([data]), {
    worksheets: "emit", sharedStrings: "cache", styles: "cache", hyperlinks: "ignore"
  });
  const values = [];
  for await (const ws of reader) {
    for await (const row of ws) values.push(row.values.slice(1));
  }
  assert.deepEqual(values, [["Vehicle Code", "Freight", "Status"], ["TEST-001", 1000.5, "ACTIVE"]]);
});
