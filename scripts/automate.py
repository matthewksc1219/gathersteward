#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
聚好管家 GatherSteward 一鍵流水線
測試 (Node) → 三語檢查 → 密鑰掃描 → 打包 zip + SHA-256 → manifest.json → 合併報告

用法:
  python3 scripts/automate.py            # 全流程
  python3 scripts/automate.py --skip-zip # 跳過打包（仍出 manifest 與報告）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = "1.3.0"
DIST = ROOT / "dist"

# 密鑰模式：只報告檔名／行號／模式名，永不印出疑似密鑰本身
SECRET_PATTERNS = [
    ("openai-style-key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_\-]{20,}")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}")),
    ("private-key-block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
    ("assigned-secret", re.compile(
        r"(?i)\b(?:api[_-]?key|secret|password|passwd|access[_-]?token)\b\s*[:=]\s*['\"][^'\"]{8,}['\"]")),
]
# 明示假 key／範例／佔位符唔算洩漏
FAKE_MARKERS = re.compile(
    r"(?i)fake|test|example|sample|placeholder|dummy|your[_-]?|xxx+|0000|123456|changeme|標示|假|範例|示例")
SCAN_EXTS = {".js", ".py", ".html", ".css", ".json", ".md", ".yml", ".yaml", ".txt", ".webmanifest"}
SKIP_DIRS = {".git", "dist", "node_modules", "__pycache__", ".github", "screenshots"}


def run_step(name, cmd, results):
    print(f"\n=== {name} ===")
    print("$ " + " ".join(cmd))
    try:
        proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=600)
        out = (proc.stdout + proc.stderr).strip()
        if out:
            print(out[-6000:])
        ok = proc.returncode == 0
    except FileNotFoundError as exc:
        print(f"找不到指令：{exc.filename}")
        ok, out = False, str(exc)
    except subprocess.TimeoutExpired:
        print("逾時 timeout")
        ok, out = False, "timeout"
    results.append({"step": name, "ok": ok, "detail": out[-2000:]})
    print(f"--- {name}: {'通過 OK' if ok else '失敗 FAILED'}")
    return ok


def secret_scan():
    print("\n=== 密鑰掃描 Secret scan ===")
    findings = []
    scanned = 0
    for path in sorted(ROOT.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in SCAN_EXTS:
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
            continue
        if path.resolve() == Path(__file__).resolve():
            continue  # 本檔含模式定義本身
        scanned += 1
        try:
            lines = path.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            continue
        for lineno, line in enumerate(lines, 1):
            for name, pattern in SECRET_PATTERNS:
                if pattern.search(line) and not FAKE_MARKERS.search(line):
                    findings.append({"file": str(path.relative_to(ROOT)), "line": lineno, "pattern": name})
    if findings:
        for f in findings:
            print(f"  [疑似密鑰] {f['file']}:{f['line']} ({f['pattern']}) — 值已隱藏，請人手核查")
    else:
        print(f"  掃描 {scanned} 個檔案，未發現疑似真密鑰（測試假 key 已按標示排除）。")
    return findings, scanned


def package_zip():
    print("\n=== 打包 Package ===")
    DIST.mkdir(exist_ok=True)
    zip_path = DIST / f"GatherSteward-v{VERSION}.zip"
    included = []
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            if any(part in SKIP_DIRS or part == "dist" for part in rel.parts):
                continue
            if path.suffix in (".pyc", ".zip"):
                continue
            zf.write(path, rel.as_posix())
            included.append(rel.as_posix())
    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    (DIST / f"GatherSteward-v{VERSION}.zip.sha256").write_text(
        f"{digest}  {zip_path.name}\n", encoding="utf-8")
    print(f"  {zip_path.relative_to(ROOT)}（{len(included)} 檔，{zip_path.stat().st_size} bytes）")
    print(f"  SHA-256: {digest}")
    return zip_path, digest, included


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="聚好管家 GatherSteward 一鍵流水線：測試→三語→密鑰掃描→打包→manifest→合併報告")
    parser.add_argument("--skip-zip", action="store_true", help="跳過打包 zip（仍出 manifest 與報告）")
    parser.add_argument("--skip-tests", action="store_true", help="跳過測試（只做掃描／打包；慎用）")
    args = parser.parse_args(argv)

    results = []
    node = shutil.which("node")
    if not args.skip_tests:
        if node:
            run_step("Node core + 三語測試", [node, "tests/test_core.js"], results)
        else:
            print("\n=== Node 測試 ===\n找不到 node，Node 測試未執行（誠實標示）。")
            results.append({"step": "Node tests", "ok": False, "detail": "node not found"})
    else:
        print("（--skip-tests：測試未執行，報告會如實標示）")

    findings, scanned = secret_scan()
    secret_ok = not findings
    results.append({"step": "Secret scan", "ok": secret_ok,
                    "detail": f"{scanned} files scanned, {len(findings)} findings"})

    zip_info = None
    if args.skip_zip:
        print("\n=== 打包 Package ===\n（--skip-zip：跳過打包）")
    elif not secret_ok:
        print("\n=== 打包 Package ===\n密鑰掃描未通過，拒絕打包，請先清除疑似密鑰。")
        results.append({"step": "Package", "ok": False, "detail": "blocked by secret scan"})
    else:
        zip_path, digest, included = package_zip()
        zip_info = {"file": str(zip_path.relative_to(ROOT)), "sha256": digest,
                    "bytes": zip_path.stat().st_size, "files": len(included)}
        results.append({"step": "Package", "ok": True, "detail": zip_info["file"]})

    DIST.mkdir(exist_ok=True)
    manifest = {
        "app": "聚好管家 GatherSteward",
        "nameZhHant": "聚好管家",
        "version": VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "testsSkipped": bool(args.skip_tests),
        "steps": [{"step": r["step"], "ok": r["ok"]} for r in results],
        "secretScan": {"filesScanned": scanned, "findings": findings},
        "package": zip_info,
    }
    manifest_path = DIST / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("\n================ 合併報告 Merged report ================")
    for r in results:
        print(f"  {'✓' if r['ok'] else '✗'} {r['step']}")
    print(f"  manifest: {manifest_path.relative_to(ROOT)}")
    if zip_info:
        print(f"  zip: {zip_info['file']}  SHA-256: {zip_info['sha256']}")
    all_ok = all(r["ok"] for r in results)
    print(f"  總結果：{'全部通過 ALL OK' if all_ok else '有步驟失敗，請看上面輸出 SOME STEPS FAILED'}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
