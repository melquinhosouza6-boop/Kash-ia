#!/usr/bin/env python3
"""Validador estrito de qualidade e integridade dos datasets do KASH Model."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
RAW_DIR = BASE_DIR / "raw"
PROCESSED_DIR = BASE_DIR / "processed"

VALID_ROLES = {"system", "user", "assistant"}


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def validate_dialogue_file(path: Path, seen_ids: set[str]) -> tuple[int, list[str], set[str]]:
    errors: list[str] = []
    prompts: set[str] = set()
    count = 0

    if not path.exists():
        return 0, [f"Arquivo ausente: {path}"], prompts

    with path.open("r", encoding="utf-8") as fh:
        for line_no, raw in enumerate(fh, start=1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                row = json.loads(stripped)
            except json.JSONDecodeError as exc:
                errors.append(f"{path.name}:{line_no} JSON inválido: {exc.msg}")
                continue

            row_id = row.get("id")
            if not isinstance(row_id, str) or not row_id.strip():
                errors.append(f"{path.name}:{line_no} id inválido")
            elif row_id in seen_ids:
                errors.append(f"{path.name}:{line_no} id duplicado: {row_id}")
            else:
                seen_ids.add(row_id)

            msgs = row.get("messages")
            if not isinstance(msgs, list) or len(msgs) < 2:
                errors.append(f"{path.name}:{line_no} messages precisa ter ao menos 2 turnos")
                continue

            prev_role = None
            has_user = False
            for idx, m in enumerate(msgs):
                role = m.get("role") if isinstance(m, dict) else None
                content = m.get("content") if isinstance(m, dict) else None
                if role not in VALID_ROLES:
                    errors.append(f"{path.name}:{line_no} role inválido no turno {idx}: {role}")
                if not isinstance(content, str) or not content.strip():
                    errors.append(f"{path.name}:{line_no} content vazio no turno {idx}")
                if role == "system" and idx != 0:
                    errors.append(f"{path.name}:{line_no} system só pode aparecer no índice 0")
                if role == "user":
                    has_user = True
                    prompts.add(normalize(content))
                if prev_role in {"user", "assistant"} and role == prev_role:
                    errors.append(f"{path.name}:{line_no} turnos consecutivos com mesmo role: {role}")
                prev_role = role

            if not has_user or msgs[-1].get("role") != "assistant":
                errors.append(f"{path.name}:{line_no} diálogo deve conter user e terminar em assistant")

            count += 1

    return count, errors, prompts


def validate_eval_file(path: Path) -> tuple[int, list[str], set[str]]:
    errors: list[str] = []
    prompts: set[str] = set()
    ids: set[str] = set()
    count = 0

    if not path.exists():
        return 0, [f"Arquivo ausente: {path}"], prompts

    with path.open("r", encoding="utf-8") as fh:
        for line_no, raw in enumerate(fh, start=1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                row = json.loads(stripped)
            except json.JSONDecodeError as exc:
                errors.append(f"{path.name}:{line_no} JSON inválido: {exc.msg}")
                continue
            row_id = row.get("id")
            if not isinstance(row_id, str) or row_id in ids:
                errors.append(f"{path.name}:{line_no} id inválido ou duplicado")
            else:
                ids.add(row_id)
            prompt = row.get("prompt")
            if not isinstance(prompt, str) or not prompt.strip():
                errors.append(f"{path.name}:{line_no} prompt vazio")
            else:
                prompts.add(normalize(prompt))
            if not isinstance(row.get("dimension"), str) or not row["dimension"].strip():
                errors.append(f"{path.name}:{line_no} dimension ausente")
            criteria = row.get("reference_criteria")
            if not isinstance(criteria, list) or not criteria:
                errors.append(f"{path.name}:{line_no} reference_criteria precisa ser lista não vazia")
            count += 1
    return count, errors, prompts


def main() -> int:
    all_errors: list[str] = []
    raw_seen_ids: set[str] = set()
    raw_prompts: set[str] = set()
    raw_total = 0

    for name in ["conversation.jsonl", "reasoning.jsonl", "coding.jsonl", "instructions.jsonl", "identity_kash.jsonl"]:
        c, errs, prompts = validate_dialogue_file(RAW_DIR / name, raw_seen_ids)
        raw_total += c
        all_errors.extend(errs)
        raw_prompts |= prompts

    eval_count, eval_errs, eval_prompts = validate_eval_file(RAW_DIR / "eval_benchmark.jsonl")
    all_errors.extend(eval_errs)

    overlap_raw_eval = raw_prompts & eval_prompts
    if overlap_raw_eval:
        all_errors.append(f"Vazamento entre raw e eval_benchmark: {len(overlap_raw_eval)} prompt(s) iguais")

    proc_train = PROCESSED_DIR / "train.jsonl"
    proc_val = PROCESSED_DIR / "val.jsonl"
    proc_seen_ids: set[str] = set()
    train_count, train_errs, train_prompts = validate_dialogue_file(proc_train, proc_seen_ids)
    val_count, val_errs, val_prompts = validate_dialogue_file(proc_val, proc_seen_ids)
    all_errors.extend(train_errs)
    all_errors.extend(val_errs)

    if train_prompts & eval_prompts:
        all_errors.append("Vazamento detectado entre train.jsonl e eval_benchmark.jsonl")
    if val_prompts & eval_prompts:
        all_errors.append("Vazamento detectado entre val.jsonl e eval_benchmark.jsonl")

    if all_errors:
        print("FALHA NA VALIDAÇÃO DE DATASETS:", file=sys.stderr)
        for err in all_errors:
            print(f" - {err}", file=sys.stderr)
        return 1

    print(
        f"Validação aprovada! raw={raw_total} exemplos | train={train_count} | val={val_count} | "
        f"eval_benchmark={eval_count} | vazamentos=0"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
