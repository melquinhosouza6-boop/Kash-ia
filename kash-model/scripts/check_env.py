#!/usr/bin/env python3
"""Verificador real de ambiente e compatibilidade para o KASH Model.

Funciona tanto com Python padrão (sem dependências externas, para diagnóstico
no container da plataforma) quanto em ambientes GPU (Google Colab / Kaggle)
com PyTorch, Transformers, PEFT e BitsAndBytes instalados.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import platform
import shutil
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SPEC_PATH = ROOT_DIR / "configs" / "model_spec.json"

REQUIRED_ML_PACKAGES = {
    "torch": "2.4.0",
    "transformers": "4.51.0",
    "peft": "0.14.0",
    "bitsandbytes": "0.45.0",
    "trl": "0.15.0",
    "datasets": "3.2.0",
    "accelerate": "1.3.0",
    "huggingface_hub": "0.28.0",
}


def read_memory_gb() -> tuple[float | None, float | None]:
    meminfo = Path("/proc/meminfo")
    if not meminfo.exists():
        return None, None
    total_kb = None
    avail_kb = None
    for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
        if line.startswith("MemTotal:"):
            total_kb = int(line.split()[1])
        elif line.startswith("MemAvailable:"):
            avail_kb = int(line.split()[1])
    total_gb = round(total_kb / (1024 * 1024), 2) if total_kb else None
    avail_gb = round(avail_kb / (1024 * 1024), 2) if avail_kb else None
    return total_gb, avail_gb


def check_packages() -> dict[str, dict[str, str | bool | None]]:
    results: dict[str, dict[str, str | bool | None]] = {}
    for pkg, min_ver in REQUIRED_ML_PACKAGES.items():
        spec = importlib.util.find_spec(pkg)
        installed = spec is not None
        version = None
        if installed:
            try:
                mod = __import__(pkg)
                version = getattr(mod, "__version__", "unknown")
            except Exception as exc:  # pragma: no cover - defensive runtime check
                version = f"import_error: {exc}"
        results[pkg] = {
            "installed": installed,
            "version": version,
            "recommended_min": min_ver,
        }
    return results


def check_gpu() -> dict[str, object]:
    nvidia_smi = shutil.which("nvidia-smi")
    info: dict[str, object] = {
        "nvidia_smi_found": bool(nvidia_smi),
        "cuda_available": False,
        "gpu_name": None,
        "vram_gb": None,
        "qlora_ready": False,
    }
    if importlib.util.find_spec("torch") is not None:
        try:
            import torch  # type: ignore

            cuda_ok = bool(torch.cuda.is_available())
            info["cuda_available"] = cuda_ok
            if cuda_ok:
                props = torch.cuda.get_device_properties(0)
                vram_gb = round(props.total_memory / (1024**3), 2)
                info["gpu_name"] = props.name
                info["vram_gb"] = vram_gb
                info["qlora_ready"] = vram_gb >= 12.0
        except Exception as exc:
            info["torch_cuda_error"] = str(exc)
    return info


def check_huggingface_model(repo_id: str) -> dict[str, object]:
    url = f"https://huggingface.co/api/models/{repo_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "kash-model-env-check/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            return {
                "reachable": True,
                "status_code": resp.status,
                "repo_id": payload.get("id", repo_id),
                "gated": payload.get("gated"),
                "license": (payload.get("cardData") or {}).get("license"),
                "safetensors_params": (payload.get("safetensors") or {}).get("total"),
            }
    except urllib.error.HTTPError as err:
        return {"reachable": False, "status_code": err.code, "error": str(err)}
    except Exception as err:
        return {"reachable": False, "error": str(err)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Verifica ambiente para o KASH Model.")
    parser.add_argument("--check-hf", action="store_true", help="Consulta metadados públicos do modelo-base no Hugging Face.")
    parser.add_argument("--json", action="store_true", help="Imprime saída estruturada em JSON.")
    args = parser.parse_args()

    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    base_repo = spec["base_model"]["repo_id"]
    total_ram, avail_ram = read_memory_gb()
    disk = shutil.disk_usage(ROOT_DIR)
    packages = check_packages()
    gpu = check_gpu()

    all_ml_installed = all(bool(item["installed"]) for item in packages.values())
    training_ready = bool(gpu.get("qlora_ready")) and all_ml_installed

    report: dict[str, object] = {
        "model_name": spec["model_name"],
        "target_version": spec["version"],
        "base_model": base_repo,
        "python_version": platform.python_version(),
        "platform": platform.platform(),
        "cpu_count": os.cpu_count(),
        "ram_total_gb": total_ram,
        "ram_available_gb": avail_ram,
        "disk_free_gb": round(disk.free / (1024**3), 2),
        "pip_available": importlib.util.find_spec("pip") is not None,
        "gpu": gpu,
        "ml_packages": packages,
        "environment_role": "cloud_gpu_training_ready" if training_ready else "local_cpu_prep_only",
        "training_ready": training_ready,
    }

    if args.check_hf:
        report["huggingface_base_model"] = check_huggingface_model(base_repo)

    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(f"KASH Model Env Check — {spec['version']} (base: {base_repo})")
        print(f"Python: {report['python_version']} | CPUs: {report['cpu_count']} | RAM livre: {avail_ram}/{total_ram} GB | Disco livre: {report['disk_free_gb']} GB")
        print(f"GPU CUDA: {gpu['cuda_available']} | Nome: {gpu['gpu_name']} | VRAM: {gpu['vram_gb']} GB")
        missing = [k for k, v in packages.items() if not v["installed"]]
        print(f"Pacotes ML ausentes neste host: {', '.join(missing) if missing else 'nenhum'}")
        print(f"Modo deste ambiente: {report['environment_role']}")
        if "huggingface_base_model" in report:
            hf = report["huggingface_base_model"]
            print(f"Hugging Face ({base_repo}): reachable={hf.get('reachable')} | gated={hf.get('gated')} | license={hf.get('license')}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
