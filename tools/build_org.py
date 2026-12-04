#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把机构题库 Word（三级理论复习题，带参考答案）转成站点格式 data/questions-org.json。

输入：题库/机构题库-三级理论（带答案）.docx（原始材料，不随仓库发布）
输出：data/questions-org.json

设计要点：
  - 新题 id 使用 ORG- 命名空间，绝不复用 L3-/L4-/N9- 的 id，老用户进度不受影响。
  - 答案一律取 docx 里的「参考答案」，不采用现有题库的答案（两套答案大量不一致）。
  - 章节 ch/sec 按题干匹配现有题库复用（判断按顺序同源，单选/多选按归一化题干匹配），
    让新分区也能按官方细目表章节刷题；没有匹配到则留空。
  - 不复用解析：机构答案与现有题库解析不一致，硬套旧解析会自相矛盾，故 exp 留空。
  - 答案来源标 src='org'（机构题库自带答案）。
"""

import difflib
import json
import os
import re
import zipfile
from collections import Counter
from xml.etree import ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "题库", "机构题库-三级理论（带答案）.docx")
LV_BANK = os.path.join(ROOT, "data", "questions.json")
OUT = os.path.join(ROOT, "data", "questions-org.json")

NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
PREFIX = {"judge": "ORG-J-", "single": "ORG-S-", "multi": "ORG-M-"}
# docx 选项序号从 65 起，对应 A..E
OPTION_KEYS = "ABCDE"


def docx_paragraphs(path):
    xml = zipfile.ZipFile(path).read("word/document.xml")
    root = ET.fromstring(xml)
    return ["".join(n.text or "" for n in p.findall(".//w:t", NS))
            for p in root.findall(".//w:p", NS)]


def norm(text):
    """题干归一化：去掉所有空白与括号形态差异（(    ) / （　　））。"""
    return re.sub(r"[\s（）()]+", "", text)


def build_index():
    """现有题库题干索引，用于复用章节。"""
    bank = json.load(open(LV_BANK, encoding="utf-8"))["questions"]
    exact = {}
    for q in bank:
        exact.setdefault(norm(q["stem"]), q)
    return exact


def section_for(stem, index):
    key = norm(stem)
    if key in index:
        q = index[key]
        return q["ch"], q["sec"]
    # 机构版个别题干措辞与题库略有出入（如「不可以」vs「可以」），用近似匹配兜底
    near = difflib.get_close_matches(key, list(index), n=1, cutoff=0.9)
    if near:
        q = index[near[0]]
        return q["ch"], q["sec"]
    return "", ""


def parse(path):
    paras = [p for p in docx_paragraphs(path) if p.strip()]
    questions = []
    section = None       # judge / single / multi
    cur = None           # 正在组装的选择题
    seq = {"judge": 0, "single": 0, "multi": 0}

    def flush():
        if not cur:
            return
        letters = "".join(OPTION_KEYS[n - 65] for n in sorted(cur["opts"]))
        ans = "".join(sorted(cur["ans"]))
        if len(ans) != (1 if section == "single" else len(ans)) or not ans:
            raise ValueError("答案无效: %s %s" % (cur["stem"][:40], ans))
        if any(c not in letters for c in ans):
            raise ValueError("答案选项不存在: %s %s / %s" % (cur["stem"][:40], ans, letters))
        cur["opts"] = {OPTION_KEYS[n - 65]: cur["opts"][n].strip() for n in sorted(cur["opts"])}
        cur["ans"] = ans
        questions.append(cur)

    for p in paras:
        if "判断题" in p and p.startswith("一、"):
            section = "judge"
            continue
        if "单选题" in p and p.startswith("二、"):
            flush(); cur = None; section = "single"
            continue
        if "多选题" in p and p.startswith("三、"):
            flush(); cur = None; section = "multi"
            continue

        if section == "judge":
            m = re.match(r"^（\s*([√×])\s*）\s*\d+\.\s*(.+)$", p)
            if not m:
                continue
            seq["judge"] += 1
            questions.append({
                "id": PREFIX["judge"] + "%04d" % seq["judge"],
                "type": "judge", "stem": m.group(2).strip(), "opts": {}, "ans": m.group(1),
                "section_hint": "",
            })
        elif section in ("single", "multi"):
            m = re.match(r"^\d+\.\s*(.+)$", p)
            if m:
                flush()
                seq[section] += 1
                cur = {
                    "id": PREFIX[section] + "%04d" % seq[section],
                    "type": section, "stem": m.group(1).strip(),
                    "opts": {}, "ans": "", "section_hint": "",
                }
                continue
            m = re.match(r"^（(\d+)）\s*(.+)$", p)
            if m and cur:
                cur["opts"][int(m.group(1))] = m.group(2)
                continue
            m = re.match(r"^参考答案\s*[：:]\s*(.+)$", p)
            if m and cur:
                cur["ans"] = re.sub(r"[\s，,、]+", "", m.group(1))
                continue
    flush()
    return questions


def main():
    if not os.path.exists(SRC):
        raise SystemExit("缺少原始文档：" + SRC)
    qs = parse(SRC)
    counts = Counter(q["type"] for q in qs)
    if counts != Counter({"judge": 300, "single": 300, "multi": 300}):
        raise SystemExit("题量异常，期望 300/300/300，实际 %s" % dict(counts))

    index = build_index()
    # 判断题与 L3 判断按顺序一一同源，直接按序号复用章节
    l3j = [x for x in json.load(open(LV_BANK, encoding="utf-8"))["questions"]
           if x["id"].startswith("L3-J-")]
    fallback = []
    for q in qs:
        if q["type"] == "judge":
            idx = int(q["id"][-4:]) - 1
            ch, sec = l3j[idx]["ch"], l3j[idx]["sec"]
        else:
            ch, sec = section_for(q["stem"], index)
        if not ch:
            fallback.append(q["id"])
        q["ch"], q["sec"] = ch, sec
        q["lv"] = 3
        q["src"] = "org"
        q["note"] = ""
        q["exp"] = ""
        q["expSrc"] = ""
        q["set"] = "org"
        del q["section_hint"]

    chapters = Counter("%s / %s" % (q["ch"], q["sec"]) for q in qs if q["ch"])
    out = {
        "meta": {
            "title": "人工智能训练师三级理论复习题（机构题库 · 带答案）",
            "set": "org",
            "total": len(qs),
            "counts": {k: counts[k] for k in ("judge", "single", "multi")},
            "chapters": dict(chapters),
            "answerSources": {"org": len(qs)},
            "version": "2026-12",
            "explained": 0,
            "explainSources": {},
        },
        "questions": qs,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print("生成 %s：%d 题 %s" % (os.path.relpath(OUT, ROOT), len(qs), dict(counts)))
    print("章节复用：%d 题，未匹配：%d %s" % (len(qs) - len(fallback), len(fallback), fallback[:10]))


if __name__ == "__main__":
    main()
