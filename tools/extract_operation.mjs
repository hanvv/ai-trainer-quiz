/* 从老式 .doc 操作技能复习题提取结构化数据 -> data/operations.json
   依赖：word-extractor（tools/package.json，npm install）
   运行：cd tools && node extract_operation.mjs
   输出：data/operations.json */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WordExtractor from 'word-extractor';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC = path.join(ROOT, '题库', '第4部分_人工智能训练师_3级_操作技能复习题.doc');
const OUT = path.join(ROOT, 'data', 'operations.json');
const ASSET_DIR = path.join(ROOT, '题库', '人工智能训练师三级上网素材');

/* 8 组代码前缀 -> 章节名（按官方操作技能考核结构） */
const GROUPS = {
  '1.1': '业务数据处理流程设计',
  '1.2': '业务数据采集与处理流程',
  '2.1': '业务模块效果优化',
  '2.2': '数据清洗与标注',
  '3.1': '模型开发与测试',
  '3.2': '智能系统交互流程设计',
  '4.1': '培训大纲编写',
  '4.2': '数据采集与处理指导'
};

function codeOf(block) {
  // 优先从正文里的 ipynb 引用取（如 1.1.1.ipynb）
  const m = block.match(/(\d\.\d\.\d)\.ipynb/);
  if (m) return m[1];
  // 答题卷 docx 类（无 ipynb）：从文本里出现的题号文件引用取
  const docx = block.match(/(\d\.\d\.\d)-/);
  if (docx) return docx[1];
  return null;
}

function section(block, name, nextNames) {
  const i = block.indexOf(name);
  if (i < 0) return '';
  const start = i + name.length;
  let end = block.length;
  for (const nn of nextNames) {
    const j = block.indexOf(nn, start);
    if (j >= 0 && j < end) end = j;
  }
  return block.slice(start, end).trim();
}

function parseRubric(block) {
  const rb = block.split('测量分评分表')[1] || '';
  const items = [];
  // 细则行：M<号> <tab> <配分> <tab> <描述> <tab> <规定值>
  const re = /M(\d+)\t(\d+)\t([^\t]+)\t([^\t]*)/g;
  let m;
  while ((m = re.exec(rb)) !== null) {
    items.push({
      id: 'M' + m[1],
      points: Number(m[2]),
      desc: m[3].trim(),
      standard: m[4].trim()
    });
  }
  if (!items.length) return { items: [], total: 0 };
  const totalMatch = rb.match(/合计配分\t(\d+)/);
  return {
    items,
    total: totalMatch ? Number(totalMatch[1]) : items.reduce((s, x) => s + x.points, 0)
  };
}

function assetList(code) {
  const dir = path.join(ASSET_DIR, code);
  if (!fs.existsSync(dir)) return [];
  // 方案 C：只收 csv/xlsx/ipynb/docx/txt，跳过 onnx/图片等大文件
  return fs.readdirSync(dir, { recursive: true })
    .filter((f) => /\.(csv|xlsx|ipynb|docx|txt)$/i.test(f))
    .filter((f) => !f.includes('__pycache__'))
    .map((f) => f.split(path.sep).join('/'))
    .sort();
}

async function main() {
  if (!fs.existsSync(SRC)) throw new Error('缺少原始文档：' + SRC);
  const doc = new WordExtractor();
  const extracted = await doc.extract(SRC);
  const text = extracted.getBody().replace(/\r/g, '');

  // 按试题单切块
  const blocks = text.split(/\n试题单\n/).slice(1);
  const questions = [];
  const usedCodes = new Set();

  for (const raw of blocks) {
    const nameMatch = raw.match(/试题名称：(.+)/);
    const name = nameMatch ? nameMatch[1].trim() : '';
    let code = codeOf(raw);
    // 兜底：按出现顺序对应 40 个素材目录编号
    if (!code) {
      const all = Object.keys(GROUPS).flatMap((p) => [1, 2, 3, 4, 5].map((n) => `${p.split('.')[0]}.${p.split('.')[1]}.${n}`));
      code = all[questions.length] || null;
    }
    if (usedCodes.has(code)) code = code + '-dup' + questions.length;
    usedCodes.add(code);

    const groupPrefix = code ? code.slice(0, 3) : '';
    const rubric = parseRubric(raw);
    questions.push({
      code,
      name,
      group: groupPrefix,
      groupName: GROUPS[groupPrefix] || '其他',
      duration: (raw.match(/考核时间：(.+)/) || [])[1]?.trim() || '',
      equipment: section(raw, '1.场地设备要求', ['2.工作任务']),
      task: section(raw, '2.工作任务', ['3.技能要求']),
      skills: section(raw, '3.技能要求', ['4.质量指标']),
      quality: section(raw, '4.质量指标', ['人工智能训练师', '试题评分表']),
      rubric: rubric.items,
      total: rubric.total,
      assets: assetList(code)
    });
  }

  // 按代码排序，保证 1.1.1 -> 4.2.5 顺序
  questions.sort((a, b) => String(a.code).localeCompare(String(b.code)));

  const groups = {};
  for (const q of questions) groups[q.group] = (groups[q.group] || 0) + 1;

  const out = {
    meta: {
      title: '人工智能训练师（三级）操作技能复习题',
      source: '第4部分_人工智能训练师_3级_操作技能复习题.doc',
      total: questions.length,
      groups,
      groupNames: GROUPS,
      assetPolicy: 'C（轻量素材：csv/xlsx/ipynb/docx/txt，跳过 onnx/图片大模型）'
    },
    questions
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n', 'utf8');
  console.log(`生成 ${path.relative(ROOT, OUT)}：${questions.length} 题，${Object.keys(groups).length} 组`);
  console.log(`评分细则总数：${questions.reduce((s, q) => s + q.rubric.length, 0)}`);
  console.log(`素材清单总数：${questions.reduce((s, q) => s + q.assets.length, 0)} 个文件`);
}

main().catch((e) => { console.error(e); process.exit(1); });
