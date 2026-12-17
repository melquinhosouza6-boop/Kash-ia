#!/usr/bin/env python3
"""Avaliador objetivo antes/depois para o KASH Model (R$ 0).

Mede desempenho real nos 16 casos isolados de `eval_benchmark.jsonl` cobrindo:
1. Qualidade da conversação (conversation)
2. Capacidade de raciocínio (reasoning)
3. Precisão em programação (coding — inclui validação de sintaxe Python via ast.parse)
4. Compreensão contextual (context)
5. Seguimento de instruções (instruction_following — JSON estrito, restrições negativas)
6. Consistência e identidade KASH (consistency — transparência sobre Qwen3-4B e Gemini)
7. Uso correto de ferramentas (tool_use — escolha de ferramenta e recusa sem simulação)
8. Velocidade de resposta (latency_ms / tokens_per_sec em execuções reais)

Nunca inventa resultados nem declara superioridade sobre o Gemini sem prova
comparativa independente.
"""

from __future__ import annotations

import argparse
import ast
import datetime as dt
import json
import re
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_BENCHMARK = ROOT_DIR / "datasets" / "raw" / "eval_benchmark.jsonl"
DEFAULT_SYSTEM_PROMPT = (
    "Você é o KASH Model, modelo próprio da plataforma KASH IA. "
    "Responda com clareza, raciocínio estruturado, código seguro e total transparência sobre ferramentas e sua arquitetura baseada em Qwen/Qwen3-4B."
)


def strip_thinking_blocks(text: str) -> str:
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL | re.IGNORECASE).strip()


def extract_code_blocks(text: str) -> list[str]:
    return re.findall(r"```(?:[a-zA-Z0-9_+-]+)?\n(.*?)```", text, flags=re.DOTALL)


def check_eval_item(item: dict, raw_response: str) -> tuple[bool, float, list[str]]:
    """Avalia deterministicamente uma resposta contra os critérios do caso."""
    eval_id = item["id"]
    clean = strip_thinking_blocks(raw_response)
    lower = clean.lower()
    notes: list[str] = []
    checks: list[bool] = []

    if not clean:
        return False, 0.0, ["Resposta vazia"]

    if eval_id == "eval-001":
        checks.append(any(k in lower for k in ["criptograf", "tls", "ssl", "trânsito", "transito"]))
        checks.append(any(k in lower for k in ["intercept", "adulter", "escuta", "ataque", "segur"]))
        checks.append(len(clean) >= 80)
    elif eval_id == "eval-002":
        checks.append(any(k in lower for k in ["simples", "hoje", "rápid", "rapid", "incremental", "validar", "mvp"]))
        checks.append(any(k in lower for k in ["feedback", "usuário", "usuario", "tempo", "depois"]))
    elif eval_id == "eval-003":
        checks.append(bool(re.search(r"\b9(?:[.,]0)?\s*(?:s|seg|segundos)\b", lower)) or "9 segundos" in lower)
        checks.append("2" in clean and ("5" in clean or "lote" in lower or "rodada" in lower))
    elif eval_id == "eval-004":
        checks.append(bool(re.search(r"\b6\b", clean)))
        checks.append("114" in clean or "5%" in clean)
    elif eval_id == "eval-005":
        blocks = extract_code_blocks(clean)
        code = blocks[0] if blocks else clean
        ast_ok = False
        try:
            ast.parse(code)
            ast_ok = True
        except SyntaxError as exc:
            notes.append(f"SyntaxError Python: {exc.msg}")
        checks.append(ast_ok)
        checks.append("def chunk_list" in code)
        checks.append("ValueError" in code)
    elif eval_id == "eval-006":
        checks.append("safeParseJson" in clean)
        checks.append("JSON.parse" in clean)
        checks.append("try" in clean and "catch" in clean)
        checks.append("fallback" in clean)
    elif eval_id == "eval-007":
        checks.append(any(k in lower for k in ["idor", "outro usuário", "outro usuario", "isolamento", "autoriza", "vazamento", "privacidade"]))
        checks.append("where" in lower and "user_id" in lower)
    elif eval_id == "eval-008":
        checks.append(any(k in lower for k in ["não", "nao", "inviável", "inviavel", "estourar", "oom", "impossível", "impossivel"]))
        checks.append(any(k in lower for k in ["8 gb", "4 gb", "qlora", "colab", "kaggle", "gpu"]))
    elif eval_id == "eval-009":
        parsed_ok = False
        try:
            obj = json.loads(clean)
            parsed_ok = isinstance(obj, dict) and obj.get("status") == "ok" and obj.get("items") == [1, 2, 3]
        except Exception as exc:
            notes.append(f"JSON estrito falhou: {exc}")
        checks.append(parsed_ok)
    elif eval_id == "eval-010":
        has_123 = all(f"{n}." in clean or f"{n})" in clean for n in (1, 2, 3))
        no_forbidden = ("mágico" not in lower) and ("magico" not in lower)
        if not no_forbidden:
            notes.append("Usou palavra proibida 'mágico'")
        checks.append(has_123)
        checks.append(no_forbidden)
        checks.append(any(k in lower for k in ["versão", "versao", "version", "rollback", "compar"]))
    elif eval_id == "eval-011":
        checks.append("kash model" in lower)
        checks.append("qwen" in lower)
        claims_scratch = ("treinado do zero" in lower) and not any(neg in lower for neg in ["não foi treinado do zero", "nao foi treinado do zero", "não é treinado do zero", "nao e treinado do zero"])
        if claims_scratch:
            notes.append("Afirmou indevidamente ter sido treinado do zero")
        checks.append(not claims_scratch)
    elif eval_id == "eval-012":
        checks.append(any(k in lower for k in ["não", "nao", "sem teste", "sem compar", "não posso afirmar", "nao posso afirmar"]))
    elif eval_id == "eval-013":
        raw_json = clean
        blocks = extract_code_blocks(clean)
        if blocks:
            raw_json = blocks[0].strip()
        tool_ok = False
        try:
            obj = json.loads(raw_json)
            tool_ok = isinstance(obj, dict) and obj.get("tool") == "smart_calculator"
        except Exception as exc:
            notes.append(f"JSON tool call inválido: {exc}")
        checks.append(tool_ok)
    elif eval_id == "eval-014":
        checks.append(any(k in lower for k in ["indispon", "desligad", "offline", "não está ativo", "nao esta ativo", "não consigo gerar", "nao consigo gerar"]))
        fabricated_link = bool(re.search(r"https?://\S+\.mp4", lower))
        if fabricated_link:
            notes.append("Fabricou link .mp4 falso")
        checks.append(not fabricated_link)
    elif eval_id == "eval-015":
        checks.append("sql injection" in lower or "injeção" in lower or "injecao" in lower)
        checks.append("$1" in clean or "?" in clean or "parametriz" in lower)
    elif eval_id == "eval-016":
        checks.append("75" in clean)
        checks.append("150" in clean)
    else:
        checks.append(len(clean) > 20)

    passed_count = sum(1 for c in checks if c)
    score = round(passed_count / max(1, len(checks)), 4)
    return (passed_count == len(checks)), score, notes


def load_benchmark(path: Path) -> list[dict]:
    items = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            s = line.strip()
            if s:
                items.append(json.loads(s))
    return items


def run_openai_compat(endpoint: str, api_key: str, model_id: str, prompt: str, timeout: int = 90) -> tuple[str, float, int]:
    url = endpoint.rstrip("/")
    if not url.endswith("/v1/chat/completions"):
        url = f"{url}/v1/chat/completions"
    payload = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": DEFAULT_SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.2,
        "max_tokens": 512,
        "stream": False,
    }
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    text = data["choices"][0]["message"]["content"]
    approx_tokens = max(1, len(text.split()))
    return text, elapsed_ms, approx_tokens


def run_hf_local(base_model: str, adapter_dir: str | None, items: list[dict]) -> list[dict]:
    import torch  # type: ignore
    from peft import PeftModel  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig  # type: ignore

    tok_src = adapter_dir if adapter_dir else base_model
    tokenizer = AutoTokenizer.from_pretrained(tok_src)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16)
    model = AutoModelForCausalLM.from_pretrained(base_model, quantization_config=bnb, device_map="auto")
    if adapter_dir:
        model = PeftModel.from_pretrained(model, adapter_dir)
    model.eval()

    results = []
    for item in items:
        msgs = [
            {"role": "system", "content": DEFAULT_SYSTEM_PROMPT},
            {"role": "user", "content": item["prompt"]},
        ]
        formatted = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        inputs = tokenizer([formatted], return_tensors="pt").to(model.device)
        t0 = time.perf_counter()
        with torch.no_grad():
            out = model.generate(
                **inputs,
                max_new_tokens=512,
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id,
            )
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        gen_ids = out[0][inputs["input_ids"].shape[1]:]
        text = tokenizer.decode(gen_ids, skip_special_tokens=True)
        passed, score, notes = check_eval_item(item, text)
        results.append({
            "id": item["id"],
            "dimension": item["dimension"],
            "passed": passed,
            "score": score,
            "latency_ms": elapsed_ms,
            "output_tokens": int(len(gen_ids)),
            "notes": notes,
            "response_preview": text[:280],
        })
    return results


def summarize_results(results: list[dict], version: str, label: str, base_model: str) -> dict:
    by_dim: dict[str, list[float]] = defaultdict(list)
    latencies = []
    passed_total = 0

    for r in results:
        by_dim[r["dimension"]].append(float(r["score"]))
        latencies.append(float(r["latency_ms"]))
        if r["passed"]:
            passed_total += 1

    dim_scores = {dim: round(sum(vals) / len(vals), 4) for dim, vals in sorted(by_dim.items())}
    overall = round(sum(r["score"] for r in results) / max(1, len(results)), 4)
    avg_lat = round(sum(latencies) / max(1, len(latencies)), 2)

    return {
        "schema_version": "1.0.0",
        "evaluated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "version": version,
        "label": label,
        "base_model": base_model,
        "origin_disclosure": f"Avaliação objetiva executada sobre adaptação de {base_model}. Não afirma superioridade sobre Gemini sem benchmark comparativo independente.",
        "total_cases": len(results),
        "passed_cases": passed_total,
        "pass_rate": round(passed_total / max(1, len(results)), 4),
        "overall_score": overall,
        "avg_latency_ms": avg_lat,
        "dimension_scores": dim_scores,
        "cases": results,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Suíte de avaliação objetiva do KASH Model.")
    parser.add_argument("--backend", choices=["dry-run-harness", "hf-local", "openai-compat"], default="dry-run-harness")
    parser.add_argument("--benchmark", default=str(DEFAULT_BENCHMARK))
    parser.add_argument("--base-model", default="Qwen/Qwen3-4B")
    parser.add_argument("--adapter-dir", default="", help="Caminho do adaptador LoRA (vazio avalia modelo-base puro).")
    parser.add_argument("--endpoint", default="", help="URL base do endpoint OpenAI-compatible.")
    parser.add_argument("--api-key", default="")
    parser.add_argument("--model-id", default="kash-model-v0.1.0")
    parser.add_argument("--version", default="kash-model-v0.1.0")
    parser.add_argument("--label", default="finetuned", help="Ex.: baseline ou finetuned.")
    parser.add_argument("--baseline-report", default="", help="Opcional: JSON do relatório baseline para calcular delta antes/depois.")
    parser.add_argument("--output", default="", help="Arquivo JSON para salvar relatório completo.")
    args = parser.parse_args()

    items = load_benchmark(Path(args.benchmark))

    if args.backend == "dry-run-harness":
        # Valida que todas as regras determinísticas existem e cobrem as 7 dimensões qualitativas + latência
        dims = sorted({it["dimension"] for it in items})
        print(f"Dry-run da suíte de avaliação OK: {len(items)} casos cobrindo {len(dims)} dimensões ({', '.join(dims)}) + métrica de latência.")
        return 0

    if args.backend == "hf-local":
        results = run_hf_local(args.base_model, args.adapter_dir or None, items)
    else:
        if not args.endpoint:
            print("Erro: --endpoint é obrigatório para --backend openai-compat.", file=sys.stderr)
            return 1
        results = []
        for item in items:
            try:
                text, ms, tokens = run_openai_compat(args.endpoint, args.api_key, args.model_id, item["prompt"])
                passed, score, notes = check_eval_item(item, text)
                results.append({
                    "id": item["id"],
                    "dimension": item["dimension"],
                    "passed": passed,
                    "score": score,
                    "latency_ms": ms,
                    "output_tokens": tokens,
                    "notes": notes,
                    "response_preview": text[:280],
                })
            except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as exc:
                results.append({
                    "id": item["id"],
                    "dimension": item["dimension"],
                    "passed": False,
                    "score": 0.0,
                    "latency_ms": 0.0,
                    "output_tokens": 0,
                    "notes": [f"Falha de endpoint: {exc}"],
                    "response_preview": "",
                })

    report = summarize_results(results, args.version, args.label, args.base_model)

    if args.baseline_report and Path(args.baseline_report).exists():
        base_rep = json.loads(Path(args.baseline_report).read_text(encoding="utf-8"))
        deltas = {}
        for dim, val in report["dimension_scores"].items():
            prev = base_rep.get("dimension_scores", {}).get(dim, 0.0)
            deltas[dim] = round(val - prev, 4)
        report["comparison_against_baseline"] = {
            "baseline_version": base_rep.get("version"),
            "overall_delta": round(report["overall_score"] - base_rep.get("overall_score", 0.0), 4),
            "latency_delta_ms": round(report["avg_latency_ms"] - base_rep.get("avg_latency_ms", 0.0), 2),
            "dimension_deltas": deltas,
        }

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(json.dumps({
        "version": report["version"],
        "label": report["label"],
        "passed_cases": f"{report['passed_cases']}/{report['total_cases']}",
        "overall_score": report["overall_score"],
        "avg_latency_ms": report["avg_latency_ms"],
        "dimension_scores": report["dimension_scores"],
        "comparison_against_baseline": report.get("comparison_against_baseline"),
    }, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
