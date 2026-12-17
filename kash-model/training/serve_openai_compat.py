#!/usr/bin/env python3
"""Servidor de inferência gratuito compatível com OpenAI Chat Completions (/v1/chat/completions).

Permite servir o KASH Model (adaptador LoRA sobre Qwen/Qwen3-4B em 4-bit ou
modelo mesclado) a partir de Google Colab, Kaggle, Hugging Face Space ou máquina
local, com streaming SSE real para integração direta com a KASH Platform.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SPEC_PATH = ROOT_DIR / "configs" / "model_spec.json"


def load_model_and_tokenizer(base_model: str, adapter_dir: str | None, load_4bit: bool):
    import torch  # type: ignore
    from peft import PeftModel  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig  # type: ignore

    tok_src = adapter_dir if adapter_dir and Path(adapter_dir).exists() else base_model
    tokenizer = AutoTokenizer.from_pretrained(tok_src)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    kwargs: dict = {"device_map": "auto"}
    if load_4bit and torch.cuda.is_available():
        kwargs["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=torch.float16,
        )
    else:
        kwargs["torch_dtype"] = torch.float16 if torch.cuda.is_available() else torch.float32

    model = AutoModelForCausalLM.from_pretrained(base_model, **kwargs)
    if adapter_dir and Path(adapter_dir).exists():
        model = PeftModel.from_pretrained(model, adapter_dir)
    model.eval()
    return model, tokenizer


def create_handler(model, tokenizer, model_version: str, base_model: str, api_token: str | None):
    from transformers import TextIteratorStreamer  # type: ignore

    class KashInferenceHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def _send_json(self, status: int, payload: dict) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _authorized(self) -> bool:
            if not api_token:
                return True
            auth = self.headers.get("Authorization", "")
            return auth == f"Bearer {api_token}"

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send_json(200, {
                    "ok": True,
                    "model": "KASH Model",
                    "version": model_version,
                    "base_model": base_model,
                })
                return
            if self.path == "/v1/models":
                self._send_json(200, {
                    "object": "list",
                    "data": [{"id": model_version, "object": "model", "owned_by": "kash-ia"}],
                })
                return
            self._send_json(404, {"error": "Rota não encontrada"})

        def do_POST(self) -> None:
            if not self._authorized():
                self._send_json(401, {"error": "Unauthorized"})
                return
            if self.path != "/v1/chat/completions":
                self._send_json(404, {"error": "Rota não encontrada"})
                return

            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            messages = body.get("messages") or []
            max_tokens = min(int(body.get("max_tokens") or 1024), 4096)
            temperature = float(body.get("temperature") or 0.6)
            stream = bool(body.get("stream", False))

            prompt_text = tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=True,
            )
            inputs = tokenizer([prompt_text], return_tensors="pt").to(model.device)
            gen_kwargs = {
                **inputs,
                "max_new_tokens": max_tokens,
                "do_sample": temperature > 0.05,
                "temperature": max(temperature, 0.01),
                "top_p": 0.9,
                "pad_token_id": tokenizer.pad_token_id,
            }

            if not stream:
                out_ids = model.generate(**gen_kwargs)
                new_tokens = out_ids[0][inputs["input_ids"].shape[1]:]
                answer = tokenizer.decode(new_tokens, skip_special_tokens=True)
                self._send_json(200, {
                    "id": f"kash-{int(time.time())}",
                    "object": "chat.completion",
                    "model": model_version,
                    "choices": [{"index": 0, "message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}],
                })
                return

            streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True)
            gen_kwargs["streamer"] = streamer
            worker = threading.Thread(target=model.generate, kwargs=gen_kwargs, daemon=True)
            worker.start()

            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()

            chat_id = f"kash-{int(time.time())}"
            for chunk in streamer:
                if not chunk:
                    continue
                event = {
                    "id": chat_id,
                    "object": "chat.completion.chunk",
                    "model": model_version,
                    "choices": [{"index": 0, "delta": {"content": chunk}, "finish_reason": None}],
                }
                self.wfile.write(f"data: {json.dumps(event, ensure_ascii=False)}\n\n".encode("utf-8"))
                self.wfile.flush()

            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()

    return KashInferenceHandler


def main() -> int:
    parser = argparse.ArgumentParser(description="Servidor OpenAI-compatible para o KASH Model.")
    parser.add_argument("--adapter-dir", default="", help="Caminho para o adaptador LoRA final.")
    parser.add_argument("--base-model", default="", help="Repositório base ou caminho mesclado.")
    parser.add_argument("--version", default="kash-model-v0.1.0", help="ID da versão exposta.")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--api-token", default="", help="Token Bearer opcional para proteger o endpoint.")
    parser.add_argument("--no-4bit", action="store_true", help="Desativa quantização 4-bit ao carregar.")
    args = parser.parse_args()

    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    base_model = args.base_model or spec["base_model"]["repo_id"]
    model, tokenizer = load_model_and_tokenizer(base_model, args.adapter_dir or None, not args.no_4bit)

    handler = create_handler(model, tokenizer, args.version, base_model, args.api_token or None)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f"[KASH Model Server] Ouvindo em http://{args.host}:{args.port} (versão={args.version})")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
