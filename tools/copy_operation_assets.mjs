/* 按方案 C 复制操作题轻量素材：题库/人工智能训练师三级上网素材/<code>/... -> assets/operation/<code>/...
   只复制 operations.json 里登记的文件（csv/xlsx/ipynb/docx/txt），跳过 onnx/图片等大文件。
   运行：node tools/copy_operation_assets.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = path.join(ROOT, 'data', 'operations.json');
const SRC = path.join(ROOT, '题库', '人工智能训练师三级上网素材');
const DST = path.join(ROOT, 'assets', 'operation');

const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let copied = 0, skipped = 0, bytes = 0;

for (const q of data.questions) {
  for (const rel of q.assets) {
    const src = path.join(SRC, q.code, rel);
    const dst = path.join(DST, q.code, rel);
    if (!fs.existsSync(src)) { skipped++; console.log('  跳过（源不存在）:', q.code, rel); continue; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied++;
    bytes += fs.statSync(dst).size;
  }
}

console.log(`复制完成：${copied} 个文件，${(bytes / 1024 / 1024).toFixed(2)} MB，跳过 ${skipped}`);
console.log('目标目录：' + path.relative(ROOT, DST));
