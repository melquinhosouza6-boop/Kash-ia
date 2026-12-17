#!/usr/bin/env python3
"""Preparador reproduzível de datasets do KASH Model.

Combina os datasets curados de alta qualidade (conversação, raciocínio,
programação, instruções e identidade KASH), executa deduplicação, verifica
vazamento zero com o conjunto de avaliação isolado (eval_benchmark.jsonl) e
gera train.jsonl, val.jsonl e manifest.json em datasets/processed/.

No Google Colab ou Kaggle (quando a biblioteca `datasets` estiver instalada e
`--hf-augment` for informado), também pode incorporar exemplos abertos do
Hugging Face Hub mantendo isolamento estrito com o conjunto de avaliação.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
RAW_DIR = BASE_DIR / "raw"
PROCESSED_DIR = BASE_DIR / "processed"

TRAIN_CATEGORIES = [
    "conversation",
    "reasoning",
    "coding",
    "instructions",
    "identity_kash",
]


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def prompt_fingerprint(messages: list[dict[str, str]]) -> str:
    user_parts = [normalize_text(m["content"]) for m in messages if m.get("role") == "user"]
    joined = "\n".join(user_parts)
    return hashlib.sha256(joined.encode("utf-8")).hexdigest()[:16]


def load_jsonl(path: Path) -> list[dict]:
    items: list[dict] = []
    if not path.exists():
        return items
    with path.open("r", encoding="utf-8") as fh:
        for line_no, raw in enumerate(fh, start=1):
            stripped = raw.strip()
            if not stripped:
                continue
            try:
                items.append(json.loads(stripped))
            except json.JSONDecodeError as exc:
                raise ValueError(f"Erro de JSON em {path}:{line_no}: {exc.msg}") from exc
    return items


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_optional_hf_examples(limit: int, eval_fps: set[str], seed: int) -> list[dict]:
    """Carrega amostras abertas opcionais apenas quando rodando em ambiente com `datasets`."""
    if limit <= 0:
        return []
    try:
        from datasets import load_dataset  # type: ignore
    except ImportError:
        print("[aviso] Pacote `datasets` não instalado neste host; seguindo apenas com corpus curado local.")
        return []

    collected: list[dict] = []
    sources = [
        ("HuggingFaceTB/smoltalk", "all", "train", "conversation"),
    ]
    rng = random.Random(seed)

    for repo_id, subset, split, category in sources:
        if len(collected) >= limit:
            break
        try:
            ds = load_dataset(repo_id, subset, split=split, streaming=True)
            for idx, row in enumerate(ds):
                if len(collected) >= limit or idx >= limit * 4:
                    break
                msgs = row.get("messages")
                if not isinstance(msgs, list) or len(msgs) < 2:
                    continue
                cleaned = []
                valid = True
                for m in msgs[:4]:
                    role = m.get("role")
                    content = (m.get("content") or "").strip()
                    if role not in {"system", "user", "assistant"} or not content:
                        valid = False
                        break
                    cleaned.append({"role": role, "content": content})
                if not valid or cleaned[-1]["role"] != "assistant":
                    continue
                if sum(len(m["content"]) for m in cleaned) > 6000:
                    continue
                fp = prompt_fingerprint(cleaned)
                if fp in eval_fps:
                    continue
                if cleaned[0]["role"] != "system":
                    cleaned.insert(
                        0,
                        {
                            "role": "system",
                            "content": "Você é o KASH Model, assistente avançado da plataforma KASH IA. Responda com clareza, precisão técnica e contexto.",
                        },
                    )
                collected.append(
                    {
                        "id": f"hf-smol-{len(collected)+1:04d}",
                        "category": category,
                        "source": repo_id,
                        "messages": cleaned,
                    }
                )
        except Exception as exc:
            print(f"[aviso] Não foi possível carregar {repo_id}: {exc}")

    rng.shuffle(collected)
    return collected[:limit]


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepara datasets train/val/eval do KASH Model.")
    parser.add_argument("--val-ratio", type=float, default=0.15, help="Fração por categoria para validação.")
    parser.add_argument("--seed", type=int, default=42, help="Semente aleatória determinística.")
    parser.add_argument("--hf-augment", type=int, default=0, help="Quantidade opcional de exemplos abertos do HF (Colab/Kaggle).")
    args = parser.parse_args()

    rng = random.Random(args.seed)

    eval_rows = load_jsonl(RAW_DIR / "eval_benchmark.jsonl")
    eval_fps = {hashlib.sha256(normalize_text(r["prompt"]).encode("utf-8")).hexdigest()[:16] for r in eval_rows}

    seen_fps: set[str] = set()
    by_category: dict[str, list[dict]] = {cat: [] for cat in TRAIN_CATEGORIES}

    for cat in TRAIN_CATEGORIES:
        raw_path = RAW_DIR / f"{cat}.jsonl"
        rows = load_jsonl(raw_path)
        for row in rows:
            msgs = row.get("messages", [])
            fp = prompt_fingerprint(msgs)
            if fp in eval_fps:
                raise RuntimeError(f"Vazamento detectado entre {raw_path.name} e eval_benchmark.jsonl ({row.get('id')})")
            if fp in seen_fps:
                continue
            seen_fps.add(fp)
            row_copy = dict(row)
            row_copy.setdefault("source", "kash_curated_core")
            by_category[cat].append(row_copy)

    if args.hf_augment > 0:
        extra_rows = load_optional_hf_examples(args.hf_augment, eval_fps | seen_fps, args.seed)
        for row in extra_rows:
            fp = prompt_fingerprint(row["messages"])
            if fp not in seen_fps and fp not in eval_fps:
                seen_fps.add(fp)
                by_category[row["category"]].append(row)

    train_rows: list[dict] = []
    val_rows: list[dict] = []

    for cat, items in by_category.items():
        shuffled = list(items)
        rng.shuffle(shuffled)
        val_count = max(1, round(len(shuffled) * args.val_ratio)) if len(shuffled) >= 4 else 0
        val_slice = shuffled[:val_count]
        train_slice = shuffled[val_count:]
        val_rows.extend(val_slice)
        train_rows.extend(train_slice)

    rng.shuffle(train_rows)
    rng.shuffle(val_rows)

    train_path = PROCESSED_DIR / "train.jsonl"
    val_path = PROCESSED_DIR / "val.jsonl"
    eval_out_path = PROCESSED_DIR / "eval_benchmark.jsonl"
    manifest_path = PROCESSED_DIR / "manifest.json"

    write_jsonl(train_path, train_rows)
    write_jsonl(val_path, val_rows)
    write_jsonl(eval_out_path, eval_rows)

    manifest = {
        "schema_version": "1.0.0",
        "seed": args.seed,
        "val_ratio": args.val_ratio,
        "hf_augment_requested": args.hf_augment,
        "counts": {
            "train": len(train_rows),
            "val": len(val_rows),
            "eval_benchmark": len(eval_rows),
        },
        "train_by_category": dict(Counter(r["category"] for r in train_rows)),
        "val_by_category": dict(Counter(r["category"] for r in val_rows)),
        "eval_by_dimension": dict(Counter(r["dimension"] for r in eval_rows)),
        "leakage_overlap_count": 0,
        "checksums_sha256": {
            "train.jsonl": file_sha256(train_path),
            "val.jsonl": file_sha256(val_path),
            "eval_benchmark.jsonl": file_sha256(eval_out_path),
        },
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"Datasets preparados: train={len(train_rows)}, val={len(val_rows)}, eval={len(eval_rows)} | "
        f"categorias={dict(manifest['train_by_category'])}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
