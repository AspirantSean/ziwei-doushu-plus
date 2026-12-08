/**
 * 最小的 .xlsx 生成器（不依赖第三方库）。
 *
 * .xlsx 本质是一个 zip，里面装几个 XML。这里用浏览器自带的 CompressionStream('deflate-raw')
 * 做 deflate 压缩，手写 zip 容器与最少的几份 OOXML 部件，Excel / WPS / Numbers 都能打开。
 * 只覆盖导出需要的能力：字符串、数字、表头样式、列宽、换行、冻结首行、自动筛选。
 * 不做公式、合并单元格之外的图表等。
 *
 * 浏览器兼容：CompressionStream 在 Chrome 80+、Edge 80+、Safari 16.4+、Firefox 113+ 可用；
 * 不可用时回退为 STORE（不压缩），文件大一些但仍可打开。
 */

export interface Cell {
  v: string | number;
  /** 粗体 */
  bold?: boolean;
  /** 自动换行 */
  wrap?: boolean;
}

export interface Sheet {
  name: string;
  /** 每列宽度（字符数） */
  widths: number[];
  /** 冻结到第几行（默认 1，即冻结表头） */
  freezeRows?: number;
  rows: (Cell | string | number | null | undefined)[][];
}

// ─── zip 容器 ──────────────────────────────────────────────

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return data;
  const cs = new CompressionStream('deflate-raw');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 写一个本地文件条目（ZIP 的 local file header + 数据 + central directory） */
async function zip(files: { name: string; data: Uint8Array }[]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const compressed = await deflate(f.data);
    const method = compressed.length < f.data.length ? 8 : 0;
    const body = method === 8 ? compressed : f.data;
    const crc = crc32(f.data);
    // local file header（30 字节 + 文件名）：
    // 签名4 | 版本(需要)2 | 标志2 | 方法2 | 修改时间2 | 修改日期2 | CRC4 | 压缩大小4 | 原始大小4 | 文件名长2 | 扩展字段长2
    const lfh = new Uint8Array(30);
    lfh.set([0x50, 0x4b, 0x03, 0x04], 0);  // 签名
    lfh.set(u16(20), 4);                    // 版本（需要）
    lfh.set(u16(0), 6);                     // 标志
    lfh.set(u16(method), 8);                // 方法
    lfh.set(u16(0), 10);                    // 修改时间
    lfh.set(u16(0x21), 12);                 // 修改日期
    lfh.set(u32(crc), 14);                  // CRC
    lfh.set(u32(body.length), 18);          // 压缩大小
    lfh.set(u32(f.data.length), 22);        // 原始大小
    lfh.set(u16(nameBytes.length), 26);     // 文件名长
    lfh.set(u16(0), 28);                    // 扩展字段长
    const local = lfh;
    chunks.push(local, nameBytes, body);
    // central directory 头（46 字节），逐字段对照 ZIP 规范：
    // 签名4 | 版本(需要)2 | 版本(制作)2 | 标志2 | 方法2 | 修改时间2 | 修改日期2 | CRC4 | 压缩大小4 | 原始大小4
    // | 文件名长2 | 扩展字段长2 | 注释长2 | 磁盘号开始2 | 内部属性2 | 外部属性4 | 本地头偏移4
    const cd = new Uint8Array(46);
    cd.set([0x50, 0x4b, 0x01, 0x02], 0);      // 签名
    cd.set(u16(20), 4);                        // 版本（需要）
    cd.set(u16(20), 6);                        // 版本（制作）
    cd.set(u16(0), 8);                         // 标志
    cd.set(u16(method), 10);                   // 方法
    cd.set(u16(0), 12);                        // 修改时间
    cd.set(u16(0x21), 14);                     // 修改日期（1980-01-01）
    cd.set(u32(crc), 16);                      // CRC
    cd.set(u32(body.length), 20);              // 压缩大小
    cd.set(u32(f.data.length), 24);            // 原始大小
    cd.set(u16(nameBytes.length), 28);         // 文件名长
    cd.set(u16(0), 30);                        // 扩展字段长
    cd.set(u16(0), 32);                        // 注释长
    cd.set(u16(0), 34);                        // 磁盘号开始
    cd.set(u16(0), 36);                        // 内部属性
    cd.set(u32(0), 38);                        // 外部属性
    cd.set(u32(offset), 42);                   // 本地头偏移
    central.push(cd, nameBytes);               // 头部之后紧跟文件名
    offset += local.length + nameBytes.length + body.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), 0, 0]);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

// ─── OOXML 部件 ────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const colName = (i: number) => {
  let s = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
};

function sheetXml(sheet: Sheet): string {
  const freeze = sheet.freezeRows ?? 1;
  const rows = sheet.rows.map((row, r) => {
    const cells = row.map((raw, c) => {
      const cell: Cell = raw === null || raw === undefined ? { v: '' } : typeof raw === 'object' ? raw : { v: raw };
      const ref = `${colName(c)}${r + 1}`;
      // 样式索引见 STYLES_XML 的说明
      const style = r === 0 ? (cell.wrap ? 4 : 1) : cell.wrap ? (cell.bold ? 5 : 2) : cell.bold ? 3 : 0;
      if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        return `<c r="${ref}" s="${style}"><v>${cell.v}</v></c>`;
      }
      // 行内字符串，省掉 sharedStrings 部件
      return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(String(cell.v))}</t></is></c>`;
    }).join('');
    // 行高：有换行的行给高一点
    const hasWrap = row.some(x => x && typeof x === 'object' && x.wrap);
    return `<row r="${r + 1}"${hasWrap ? ' ht="90" customHeight="1"' : ''}>${cells}</row>`;
  }).join('');
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, w)}" customWidth="1"/>`).join('');
  const lastRef = `${colName(Math.max(0, (sheet.rows[0]?.length ?? 1) - 1))}${Math.max(1, sheet.rows.length)}`;
  const pane = freeze > 0 ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0" ${pane ? '' : 'tabSelected="1"'}>${pane}</sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData>${rows}</sheetData>
${sheet.rows.length > 1 ? `<autoFilter ref="A1:${lastRef}"/>` : ''}
</worksheet>`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4">
<font><sz val="10"/><name val="Microsoft YaHei"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
<font><sz val="10"/><name val="Microsoft YaHei"/></font>
<font><b/><sz val="10"/><name val="Microsoft YaHei"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF8A6A1E"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0"
 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"
 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"
 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"
 applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** 生成 .xlsx 文件内容 */
export async function buildXlsx(sheets: Sheet[]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const n = sheets.length;
  const sheetEntries = sheets.map((s, i) => `<sheet name="${esc(s.name.replace(/[\\/*?:[\]]/g, '_'))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const sheetRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  const files = [
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}
</Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheetEntries}</sheets>
</workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRels}
<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`) },
    { name: 'xl/styles.xml', data: enc.encode(STYLES_XML) },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s)) })),
  ];
  return zip(files);
}

/** 在浏览器里触发下载 */
export function downloadBlob(bytes: Uint8Array, filename: string, mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
