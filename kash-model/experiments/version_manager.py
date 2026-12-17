#!/usr/bin/env python3
"""Gerenciador de versionamento e registro de experimentos do KASH Model."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
REGISTRY_PATH = ROOT_DIR / "experiments" / "registry.json"
ACTIVE_RELEASE_PATH = ROOT_DIR / "configs" / "active_release.json"


def load_registry() -> dict:
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def save_registry(data: dict) -> None:
    REGISTRY_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def cmd_list() -> int:
    reg = load_registry()
    print(f"KASH Model Family: {reg['model_family']} | Base: {reg['base_model']} | Versão ativa: {reg.get('active_version') or 'nenhuma ainda'}")
    print(f"Baseline: {reg['baseline_reference']['id']} ({reg['baseline_reference']['status']})")
    runs = reg.get("runs", [])
    if not runs:
        print("Nenhum experimento treinado registrado ainda.")
        return 0
    for run in runs:
        m = run.get("metrics", {})
        ev = run.get("evaluation", {})
        print(
            f"- {run['run_id']} | ver={run['version']} | status={run.get('status')} | "
            f"train_loss={m.get('train_loss')} | eval_loss={m.get('eval_loss')} | "
            f"benchmark={ev.get('overall_score')} | latency_ms={ev.get('avg_latency_ms')}"
        )
    return 0


def cmd_record_eval(report_path: Path, run_id: str | None) -> int:
    if not report_path.exists():
        print(f"Erro: relatório não encontrado em {report_path}", file=sys.stderr)
        return 1
    report = json.loads(report_path.read_text(encoding="utf-8"))
    reg = load_registry()

    if report.get("label") == "baseline":
        reg["baseline_reference"] = {
            **reg["baseline_reference"],
            "status": "evaluated",
            "evaluated_at": report.get("evaluated_at"),
            "overall_score": report.get("overall_score"),
            "avg_latency_ms": report.get("avg_latency_ms"),
            "dimension_scores": report.get("dimension_scores"),
        }
        save_registry(reg)
        print(f"Baseline atualizado com overall_score={report.get('overall_score')}")
        return 0

    runs = reg.get("runs", [])
    target = None
    for r in reversed(runs):
        if (run_id and r.get("run_id") == run_id) or (not run_id and r.get("version") == report.get("version")):
            target = r
            break

    if target is None:
        target = {
            "run_id": run_id or f"{report['version']}-eval-{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')}",
            "version": report["version"],
            "base_model": report.get("base_model", reg["base_model"]),
            "method": "QLoRA-4bit-NF4",
            "created_at": report.get("evaluated_at"),
            "metrics": {},
        }
        runs.append(target)
        reg["runs"] = runs

    target["evaluation"] = {
        "evaluated_at": report.get("evaluated_at"),
        "passed_cases": report.get("passed_cases"),
        "total_cases": report.get("total_cases"),
        "overall_score": report.get("overall_score"),
        "avg_latency_ms": report.get("avg_latency_ms"),
        "dimension_scores": report.get("dimension_scores"),
        "comparison_against_baseline": report.get("comparison_against_baseline"),
    }
    target["status"] = "evaluated"
    save_registry(reg)
    print(f"Avaliação registrada para {target['run_id']}: score={report.get('overall_score')} | latência={report.get('avg_latency_ms')}ms")
    return 0


def cmd_promote(version: str, min_score: float) -> int:
    reg = load_registry()
    candidates = [r for r in reg.get("runs", []) if r.get("version") == version]
    if not candidates:
        print(f"Erro: versão '{version}' não encontrada em registry.json.", file=sys.stderr)
        return 1
    latest = candidates[-1]
    ev = latest.get("evaluation") or {}
    score = ev.get("overall_score")
    if latest.get("status") not in {"evaluated", "promoted_active"} or score is None:
        print(f"Erro: a versão '{version}' precisa passar pela avaliação antes de ser promovida.", file=sys.stderr)
        return 1
    if float(score) < min_score:
        print(f"Erro: score {score} abaixo do mínimo exigido ({min_score}) para promoção.", file=sys.stderr)
        return 1

    for r in reg.get("runs", []):
        if r.get("status") == "promoted_active":
            r["status"] = "evaluated"
    latest["status"] = "promoted_active"
    reg["active_version"] = version
    save_registry(reg)

    release_snapshot = {
        "model_name": reg["model_family"],
        "active_version": version,
        "run_id": latest["run_id"],
        "base_model": latest["base_model"],
        "status": "promoted_active",
        "promoted_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "evaluation": ev,
        "origin_disclosure": f"Adaptado via QLoRA sobre {latest['base_model']}. Não treinado do zero.",
    }
    ACTIVE_RELEASE_PATH.write_text(json.dumps(release_snapshot, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Versão {version} promovida com sucesso (score={score}).")
    return 0


def cmd_compare(version_a: str, version_b: str) -> int:
    reg = load_registry()

    def resolve(ver: str) -> dict | None:
        if ver == "baseline":
            b = reg.get("baseline_reference", {})
            return {"version": "baseline", "evaluation": {"overall_score": b.get("overall_score"), "avg_latency_ms": b.get("avg_latency_ms"), "dimension_scores": b.get("dimension_scores")}}
        matches = [r for r in reg.get("runs", []) if r.get("version") == ver]
        return matches[-1] if matches else None

    a = resolve(version_a)
    b = resolve(version_b)
    if not a or not b:
        print("Erro: informe versões válidas (ex.: 'baseline' ou 'kash-model-v0.1.0').", file=sys.stderr)
        return 1

    print(json.dumps({"left": a, "right": b}, indent=2, ensure_ascii=False))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Gerenciador de versões e experimentos do KASH Model.")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list", help="Lista versões registradas no registry.json.")

    rec = sub.add_parser("record-eval", help="Registra relatório JSON de avaliação em registry.json.")
    rec.add_argument("--report", required=True, help="Caminho para o JSON gerado por evaluate_kash_model.py.")
    rec.add_argument("--run-id", default=None)

    prom = sub.add_parser("promote", help="Promove uma versão avaliada como active_version.")
    prom.add_argument("--version", required=True)
    prom.add_argument("--min-score", type=float, default=0.75)

    comp = sub.add_parser("compare", help="Compara duas versões (ou baseline vs versão).")
    comp.add_argument("version_a")
    comp.add_argument("version_b")

    args = parser.parse_args()
    if args.command == "list":
        return cmd_list()
    if args.command == "record-eval":
        return cmd_record_eval(Path(args.report), args.run_id)
    if args.command == "promote":
        return cmd_promote(args.version, args.min_score)
    if args.command == "compare":
        return cmd_compare(args.version_a, args.version_b)
    return 1


if __name__ == "__main__":
    sys.exit(main())
