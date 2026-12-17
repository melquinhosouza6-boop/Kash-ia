#!/usr/bin/env python3
"""Exporta o KASH Model (merge LoRA -> FP16 + instruções de quantização GGUF Q4_K_M)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SPEC_PATH = ROOT_DIR / "configs" / "model_spec.json"


def main() -> int:
    parser = argparse.ArgumentParser(description="Exporta adaptador LoRA do KASH Model para formato mesclado.")
    parser.add_argument("--adapter-dir", required=True, help="Diretório do adaptador final (ex.: .../final_adapter).")
    parser.add_argument("--merged-dir", required=True, help="Diretório de saída do modelo mesclado FP16.")
    parser.add_argument("--base-model", default="", help="Sobrescreve base model do model_spec.json.")
    parser.add_argument("--print-gguf-commands", action="store_true", help="Apenas imprime comandos llama.cpp para gerar GGUF Q4_K_M.")
    args = parser.parse_args()

    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    base_model = args.base_model or spec["base_model"]["repo_id"]

    if args.print_gguf_commands:
        print("# Comandos gratuitos com llama.cpp após mesclar o modelo:")
        print("git clone --depth 1 https://github.com/ggml-org/llama.cpp")
        print("pip install -r llama.cpp/requirements.txt")
        print(f"python3 llama.cpp/convert_hf_to_gguf.py {args.merged_dir} --outfile kash-model-f16.gguf --outtype f16")
        print("cmake -B llama.cpp/build llama.cpp && cmake --build llama.cpp/build --target llama-quantize -j 2")
        print("./llama.cpp/build/bin/llama-quantize kash-model-f16.gguf kash-model-v0.1.0-q4_k_m.gguf Q4_K_M")
        return 0

    import torch  # type: ignore
    from peft import PeftModel  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    adapter_path = Path(args.adapter_dir)
    if not adapter_path.exists():
        print(f"Erro: adaptador não encontrado em {adapter_path}", file=sys.stderr)
        return 1

    print(f"[KASH Model] Carregando modelo-base {base_model} em FP16 para merge...")
    tokenizer = AutoTokenizer.from_pretrained(str(adapter_path))
    base = AutoModelForCausalLM.from_pretrained(
        base_model,
        torch_dtype=torch.float16,
        device_map="cpu",
        low_cpu_mem_usage=True,
    )
    peft_model = PeftModel.from_pretrained(base, str(adapter_path))
    merged = peft_model.merge_and_unload()

    out_dir = Path(args.merged_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    merged.save_pretrained(str(out_dir), safe_serialization=True)
    tokenizer.save_pretrained(str(out_dir))
    print(f"[KASH Model] Modelo mesclado salvo em {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
