#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""列出机构题库与等级认定题库的答案差异，输出 Markdown 清单。

判断题按序号一一对应；单选/多选按归一化题干匹配。
多选题答案按选项集合比较（顺序不同不算差异）。
"""

import json
import os
import re
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORG = os.path.join(ROOT, "data", "questions-org.json")
LV = os.path.join(ROOT, "data", "questions.json")
OUT = os.path.join(ROOT, "题库复核材料", "机构题库答案差异清单.md")


def norm(text):
    return re.sub(r"[\s（）()]+", "", text)


def ans_set(ans, typ):
    if typ == "multi":
        return set(ans)
    return ans


def main():
    org = json.load(open(ORG, encoding="utf-8"))["questions"]
    lv = json.load(open(LV, encoding="utf-8"))["questions"]
    lv_idx = {}
    for q in lv:
        lv_idx.setdefault(norm(q["stem"]), q)
    lv_judge = [q for q in lv if q["id"].startswith("L3-J-")]

    groups = defaultdict(list)
    for q in org:
        if q["type"] == "judge":
            twin = lv_judge[int(q["id"][-4:]) - 1]
        else:
            twin = lv_idx.get(norm(q["stem"]))
        if not twin:
            continue
        if ans_set(q["ans"], q["type"]) != ans_set(twin["ans"], q["type"]):
            groups[q["type"]].append((q, twin))

    type_names = {"judge": "判断题", "single": "单选题", "multi": "多选题"}
    lines = [
        "# 机构题库 vs 等级认定题库 · 答案差异清单",
        "",
        "机构题库 900 题中，与等级认定题库题干同源但**答案不同**的题目如下。",
        "多选题按选项集合比较（顺序不同不算差异）。两分区答案体系独立，请以正式教材和官方考试为准。",
        "",
        "| 题型 | 差异数 | 机构题量 |",
        "| --- | ---: | ---: |",
    ]
    for typ in ("judge", "single", "multi"):
        lines.append("| %s | %d | 300 |" % (type_names[typ], len(groups[typ])))
    lines.append("| **合计** | **%d** | **900** |" % sum(len(v) for v in groups.values()))
    lines.append("")

    for typ in ("judge", "single", "multi"):
        lines.extend(["## %s（%d 道）" % (type_names[typ], len(groups[typ])), ""])
        if not groups[typ]:
            lines.append("无差异。")
            lines.append("")
        for q, twin in groups[typ]:
            lines.extend([
                "### %s ↔ %s" % (q["id"], twin["id"]),
                "- 章节：%s / %s" % (q["ch"], q["sec"]),
                "- 题干：%s" % q["stem"],
                "- **机构答案：%s** ｜ 等级认定题库答案：%s" % (q["ans"], twin["ans"]),
                "",
            ])

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print("已生成 %s" % os.path.relpath(OUT, ROOT))
    for typ in ("judge", "single", "multi"):
        print("  %s: %d 道" % (type_names[typ], len(groups[typ])))


if __name__ == "__main__":
    main()
