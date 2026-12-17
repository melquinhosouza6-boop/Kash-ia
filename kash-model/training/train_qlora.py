#!/usr/bin/env python3
"""Script reproduzível de fine-tuning QLoRA (4-bit) para o KASH Model.

Projetado para GPUs gratuitas (Google Colab T4 15 GB / Kaggle T4/P100 16 GB).
Suporta retomada automática de checkpoints para lidar com desconexões de
sessões gratuitas sem recorrer a scripts artificiais anti-inatividade.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SPEC_PATH = ROOT_DIR / "configs" / "model_spec.json"
MANIFEST_PATH = ROOT_DIR / "datasets" / "processed" / "manifest.json"
TRAIN_FILE = ROOT_DIR / "datasets" / "processed" / "train.jsonl"
VAL_FILE = ROOT_DIR / "datasets" / "processed" / "val.jsonl"
REGISTRY_PATH = ROOT_DIR / "experiments" / "registry.json"


def find_latest_checkpoint(output_dir: Path) -> str | None:
    if not output_dir.exists():
        return None
    candidates: list[tuple[int, Path]] = []
    for entry in output_dir.iterdir():
        if entry.is_dir():
            match = re.fullmatch(r"checkpoint-(\d+)", entry.name)
            if match:
                candidates.append((int(match.group(1)), entry))
    if not candidates:
        return None
    candidates.sort(key=lambda item: item[0])
    return str(candidates[-1][1])


def update_registry(entry: dict, set_active: bool = False) -> None:
    registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    runs = [r for r in registry.get("runs", []) if r.get("run_id") != entry["run_id"]]
    runs.append(entry)
    registry["runs"] = runs
    if set_active:
        registry["active_version"] = entry["version"]
    REGISTRY_PATH.write_text(json.dumps(registry, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Treinamento QLoRA do KASH Model.")
    parser.add_argument("--version", default="kash-model-v0.1.0", help="Versão semântica do experimento.")
    parser.add_argument("--output-dir", default=str(ROOT_DIR / "artifacts" / "kash-model-v0.1.0"), help="Diretório de checkpoints e adaptador.")
    parser.add_argument("--epochs", type=float, default=None, help="Sobrescreve num_train_epochs do model_spec.json.")
    parser.add_argument("--max-steps", type=int, default=-1, help="Limite opcional de passos (-1 = usar épocas).")
    parser.add_argument("--lr", type=float, default=None, help="Taxa de aprendizado.")
    parser.add_argument("--max-seq-length", type=int, default=None, help="Comprimento máximo de sequência.")
    parser.add_argument("--save-steps", type=int, default=25, help="Frequência de salvamento de checkpoints.")
    parser.add_argument("--resume-from-checkpoint", default="auto", help="'auto', caminho específico ou 'none'.")
    parser.add_argument("--notes", default="QLoRA SFT inicial sobre Qwen/Qwen3-4B com corpus curado KASH IA.", help="Notas do experimento.")
    parser.add_argument("--push-to-hub", action="store_true", help="Envia adaptador LoRA ao Hugging Face Hub após treino.")
    parser.add_argument("--hub-repo-id", default="", help="Repositório destino no Hugging Face (ex.: usuario/kash-model-v0.1-lora).")
    parser.add_argument("--dry-run-config", action="store_true", help="Valida configuração e sai sem carregar GPU/pesos.")
    args = parser.parse_args()

    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {}
    qlora = spec["qlora_defaults"]
    base_model = spec["base_model"]["repo_id"]

    output_dir = Path(args.output_dir)
    epochs = args.epochs if args.epochs is not None else float(qlora["num_train_epochs"])
    lr = args.lr if args.lr is not None else float(qlora["learning_rate"])
    max_seq_len = args.max_seq_length if args.max_seq_length is not None else int(qlora["max_seq_length"])

    resume_ckpt: str | None = None
    if args.resume_from_checkpoint == "auto":
        resume_ckpt = find_latest_checkpoint(output_dir)
    elif args.resume_from_checkpoint not in {"", "none", "None"}:
        resume_ckpt = args.resume_from_checkpoint

    resolved_cfg = {
        "version": args.version,
        "base_model": base_model,
        "output_dir": str(output_dir),
        "train_file": str(TRAIN_FILE),
        "val_file": str(VAL_FILE),
        "epochs": epochs,
        "max_steps": args.max_steps,
        "learning_rate": lr,
        "max_seq_length": max_seq_len,
        "lora_r": qlora["lora_r"],
        "lora_alpha": qlora["lora_alpha"],
        "resume_checkpoint": resume_ckpt,
        "train_count": manifest.get("counts", {}).get("train"),
        "val_count": manifest.get("counts", {}).get("val"),
    }

    if args.dry_run_config:
        print(json.dumps(resolved_cfg, indent=2, ensure_ascii=False))
        return 0

    if not TRAIN_FILE.exists() or not VAL_FILE.exists():
        print("Erro: execute `python3 kash-model/datasets/prepare_datasets.py` antes do treino.", file=sys.stderr)
        return 1

    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

    import torch  # type: ignore
    from datasets import load_dataset  # type: ignore
    from peft import LoraConfig  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig  # type: ignore
    from trl import SFTConfig, SFTTrainer  # type: ignore

    if not torch.cuda.is_available():
        print("Erro: nenhuma GPU CUDA detectada. Execute este script no Google Colab (T4) ou Kaggle (T4/P100).", file=sys.stderr)
        return 2

    use_bf16 = torch.cuda.is_bf16_supported()
    compute_dtype = torch.bfloat16 if use_bf16 else torch.float16

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True,
        bnb_4bit_compute_dtype=compute_dtype,
    )

    print(f"[KASH Model] Carregando tokenizer e modelo-base {base_model} em 4-bit NF4...")
    tokenizer = AutoTokenizer.from_pretrained(base_model, trust_remote_code=False)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "right"

    model = AutoModelForCausalLM.from_pretrained(
        base_model,
        quantization_config=bnb_config,
        device_map="auto",
        torch_dtype=compute_dtype,
    )
    model.config.use_cache = False

    raw_ds = load_dataset(
        "json",
        data_files={"train": str(TRAIN_FILE), "validation": str(VAL_FILE)},
    )

    def format_dialogue(example: dict) -> dict[str, str]:
        text = tokenizer.apply_chat_template(
            example["messages"],
            tokenize=False,
            add_generation_prompt=False,
        )
        return {"text": text}

    train_ds = raw_ds["train"].map(format_dialogue, remove_columns=raw_ds["train"].column_names)
    val_ds = raw_ds["validation"].map(format_dialogue, remove_columns=raw_ds["validation"].column_names)

    peft_config = LoraConfig(
        r=int(qlora["lora_r"]),
        lora_alpha=int(qlora["lora_alpha"]),
        lora_dropout=float(qlora["lora_dropout"]),
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=list(qlora["target_modules"]),
    )

    output_dir.mkdir(parents=True, exist_ok=True)
    sft_args = SFTConfig(
        output_dir=str(output_dir),
        num_train_epochs=epochs,
        max_steps=args.max_steps,
        per_device_train_batch_size=int(qlora["per_device_train_batch_size"]),
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=int(qlora["gradient_accumulation_steps"]),
        learning_rate=lr,
        lr_scheduler_type=str(qlora["lr_scheduler_type"]),
        warmup_ratio=float(qlora["warmup_ratio"]),
        weight_decay=0.02,
        optim=str(qlora["optim"]),
        logging_steps=5,
        save_strategy="steps",
        save_steps=args.save_steps,
        save_total_limit=int(qlora["save_total_limit"]),
        eval_strategy="steps",
        eval_steps=args.save_steps,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        gradient_checkpointing=bool(qlora["gradient_checkpointing"]),
        gradient_checkpointing_kwargs={"use_reentrant": False},
        fp16=not use_bf16,
        bf16=use_bf16,
        dataset_text_field="text",
        max_length=max_seq_len,
        report_to="none",
        seed=42,
    )

    trainer = SFTTrainer(
        model=model,
        args=sft_args,
        train_dataset=train_ds,
        eval_dataset=val_ds,
        processing_class=tokenizer,
        peft_config=peft_config,
    )

    started = time.time()
    print(f"[KASH Model] Iniciando treino QLoRA (resume={resume_ckpt or 'do início'})...")
    train_result = trainer.train(resume_from_checkpoint=resume_ckpt)
    eval_metrics = trainer.evaluate()
    elapsed = round(time.time() - started, 2)

    final_adapter_dir = output_dir / "final_adapter"
    trainer.save_model(str(final_adapter_dir))
    tokenizer.save_pretrained(str(final_adapter_dir))

    gpu_name = torch.cuda.get_device_name(0)
    run_id = f"{args.version}-{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"
    run_record = {
        "run_id": run_id,
        "version": args.version,
        "base_model": base_model,
        "method": "QLoRA-4bit-NF4",
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "hardware": gpu_name,
        "elapsed_seconds": elapsed,
        "hyperparameters": resolved_cfg,
        "dataset_checksums": manifest.get("checksums_sha256", {}),
        "metrics": {
            "train_loss": round(float(train_result.training_loss), 4),
            "eval_loss": round(float(eval_metrics.get("eval_loss", 0.0)), 4),
            "global_step": int(train_result.global_step),
        },
        "adapter_path": str(final_adapter_dir),
        "notes": args.notes,
        "status": "trained_pending_benchmark",
    }
    update_registry(run_record, set_active=True)

    summary_path = output_dir / "training_summary.json"
    summary_path.write_text(json.dumps(run_record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[KASH Model] Treino concluído em {elapsed}s | train_loss={run_record['metrics']['train_loss']} | eval_loss={run_record['metrics']['eval_loss']}")
    print(f"[KASH Model] Adaptador salvo em: {final_adapter_dir}")

    if args.push_to_hub and args.hub_repo_id:
        print(f"[KASH Model] Enviando adaptador LoRA para Hugging Face Hub: {args.hub_repo_id}")
        trainer.model.push_to_hub(args.hub_repo_id)
        tokenizer.push_to_hub(args.hub_repo_id)

    return 0


if __name__ == "__main__":
    sys.exit(main())
