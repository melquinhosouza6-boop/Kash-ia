# KASH Model — Núcleo do Modelo Próprio da KASH IA

**Nome oficial:** `KASH Model`  
**Versão inicial alvo:** `kash-model-v0.1.0`  
**Orçamento de infraestrutura:** `R$ 0` (100% open-source e computação gratuita na nuvem)

> **Transparência Técnica:** O `KASH Model` não é pré-treinado do zero. Ele utiliza **fine-tuning supervisionado (QLoRA 4-bit NF4)** sobre os pesos abertos de **`Qwen/Qwen3-4B`** (licença `Apache-2.0`), preservando atribuição transparente ao modelo-base e adicionando personalidade KASH, raciocínio estruturado, programação, seguimento de instruções e uso de ferramentas.

---

## 1. Decisão da FASE 4: Escolha do Modelo-Base Único

Investigação comparativa executada diretamente contra a API e os arquivos de configuração do Hugging Face:

| Critério | `Qwen/Qwen3-4B` (**Selecionado**) | `google/gemma-3-4b-it` (Descartado na v0.1) |
| --- | --- | --- |
| Parâmetros totais | `4.02B` (`3.6B` não-embedding) | `4.30B` (inclui torre de visão SigLIP) |
| Arquitetura | `Qwen3ForCausalLM` (36 camadas, GQA 32Q/8KV) | Multimodal texto + imagem |
| Janela de contexto | `32.768` tokens nativos (`131K` com YaRN) | `128K` tokens |
| Licença | `Apache-2.0` (permissiva para uso comercial) | `Gemma Terms of Use` (restritiva) |
| Acesso (`gated`) | `False` — download público direto sem bloqueio | `manual` — exige aceite manual + `HF_TOKEN` |
| Modo Thinking / Non-Thinking | Sim, nativo em um único modelo (`<think>`) | Não nativo no mesmo formato híbrido |
| VRAM QLoRA 4-bit (T4 16 GB) | ~`6,0 – 9,0 GB` (folga segura em T4 gratuita) | ~`8,5 – 11,5 GB` (mais apertado com multimodal) |
| Tamanho GGUF `Q4_K_M` | ~`2,5 GB` | ~`2,7 GB` |

### Por que `Qwen/Qwen3-4B` venceu
1. **Zero atrito em notebooks gratuitos (`gated: false`):** Google Colab e Kaggle baixam os pesos diretamente sem tokens privados ou bloqueios 401.
2. **Licença `Apache-2.0`:** permite evoluir, versionar, distribuir adaptadores LoRA e servir o KASH Model com liberdade comercial.
3. **Dual-mode nativo:** suporta raciocínio passo a passo (`thinking`) e resposta rápida (`non-thinking`), alinhado exatamente ao **KASH Intelligence Engine**.
4. **Eficiência em GPU gratuita T4 (15–16 GB):** sobra memória para gradient checkpointing, sequências de até 1536–2048 tokens e salvamento seguro de checkpoints.

---

## 2. Estrutura Completa de Diretórios

```text
kash-model/
├── README.md                              # Este guia técnico
├── requirements-train.txt                 # Dependências open-source para GPU (Colab/Kaggle)
├── configs/
│   ├── model_spec.json                    # Especificação oficial e hiperparâmetros QLoRA
│   └── active_release.json                # Snapshot da versão ativa promovida para a plataforma
├── datasets/
│   ├── raw/
│   │   ├── conversation.jsonl             # Diálogos naturais em PT-BR (12 exemplos)
│   │   ├── reasoning.jsonl                # Raciocínio lógico/matemático passo a passo (12 exemplos)
│   │   ├── coding.jsonl                   # Engenharia de software, TS/Python/SQL (12 exemplos)
│   │   ├── instructions.jsonl             # Seguimento estrito de formato/JSON/restrições (12 exemplos)
│   │   ├── identity_kash.jsonl            # Identidade, honestidade técnica e regras R$ 0 (12 exemplos)
│   │   └── eval_benchmark.jsonl           # Benchmark disjunto held-out com 16 casos (8 dimensões)
│   ├── processed/                         # Saída gerada por prepare_datasets.py (train/val/eval + manifest)
│   ├── prepare_datasets.py                # Embaralhamento determinístico, split e proteção anti-vazamento
│   └── validate_dataset.py                # Auditoria de formato chat, placeholders e vazamento
├── training/
│   ├── train_qlora.py                     # Fine-tuning 4-bit QLoRA com SFTTrainer e retomada de checkpoint
│   ├── export_model.py                    # Merge LoRA -> FP16 e instruções GGUF Q4_K_M (llama.cpp)
│   └── serve_openai_compat.py             # Servidor HTTP/SSE OpenAI-compatible (/health, /v1/models, /v1/chat/completions)
├── eval/
│   ├── evaluate_kash_model.py             # Avaliador determinístico em 8 dimensões + delta vs baseline
│   └── reports/                           # Relatórios JSON gerados antes/depois do treinamento
├── experiments/
│   ├── registry.json                      # Histórico versionado de runs e métricas
│   └── version_manager.py                 # CLI para listar, registrar avaliações, comparar e promover versões
├── notebooks/
│   ├── kash_model_colab_t4.ipynb          # Pipeline reproduzível para Google Colab T4 (com Drive checkpoints)
│   └── kash_model_kaggle_t4.ipynb         # Pipeline reproduzível para Kaggle T4 / P100
└── scripts/
    └── check_env.py                       # Diagnóstico de hardware, pacotes ML e alcançabilidade no Hugging Face
```

---

## 3. Verificação do Ambiente e Preparação dos Datasets (Local / CPU)

```bash
# 1. Diagnóstico do ambiente atual e acessibilidade do Qwen/Qwen3-4B
python3 kash-model/scripts/check_env.py --check-hf --json

# 2. Gerar splits train/val/eval e validar zero vazamento
python3 kash-model/datasets/prepare_datasets.py
python3 kash-model/datasets/validate_dataset.py

# 3. Validar hiperparâmetros do QLoRA sem exigir GPU local
python3 kash-model/training/train_qlora.py --dry-run-config

# 4. Validar suíte de avaliação e registro de versões
python3 kash-model/eval/evaluate_kash_model.py --backend dry-run-harness
python3 kash-model/experiments/version_manager.py list
```

> **Opcional para treinos maiores:** `prepare_datasets.py` aceita `--hf-augment` em ambientes com `datasets` instalado para incorporar amostras públicas abertas mantendo deduplicação automática contra o `eval_benchmark.jsonl`.

---

## 4. Execução do Treinamento Gratuito na Nuvem (FASE 6)

### Opção A — Google Colab (GPU T4 16 GB gratuita)
1. Abra `kash-model/notebooks/kash_model_colab_t4.ipynb` no Google Colab (`Runtime -> Change runtime type -> T4 GPU`).
2. Monte o Google Drive na célula correspondente para persistir checkpoints mesmo se a sessão gratuita expirar.
3. Execute as células em ordem:
   - Diagnóstico e instalação das bibliotecas de `requirements-train.txt`.
   - Preparação/validação dos datasets.
   - Avaliação **baseline** do `Qwen/Qwen3-4B` puro (`eval/reports/baseline_qwen3_4b.json`).
   - Treinamento QLoRA (`train_qlora.py --resume-from-checkpoint auto`).
   - Avaliação **pós-treino** comparada ao baseline (`--baseline-report`).
   - Registro e promoção controlada com `version_manager.py`.
4. **Regra de conformidade:** Não utilize scripts artificiais para impedir desconexão por inatividade. Se a sessão encerrar, basta reexecutar com `--resume-from-checkpoint auto`.

### Opção B — Kaggle Notebooks (GPU T4 / P100 gratuita)
1. Importe `kash-model/notebooks/kash_model_kaggle_t4.ipynb` com `Accelerator: GPU T4 x2` ou `P100` e `Internet: On`.
2. Os artefatos e checkpoints são gravados em `/kaggle/working/kash-artifacts` para download ou persistência entre versões do notebook.

---

## 5. Avaliação Antes/Depois e Versionamento

O script `kash-model/eval/evaluate_kash_model.py` mede **8 dimensões** usando casos held-out (`eval_benchmark.jsonl`) com verificadores determinísticos (sem dependência de LLM pago como juiz):
1. **Conversação (`conversation`)** — Clareza e coerência em PT-BR
2. **Raciocínio (`reasoning`)** — Exatidão lógica e matemática
3. **Programação (`coding`)** — Código sintaticamente validado via `ast.parse` em Python
4. **Compreensão contextual (`context`)** — Uso fiel de fatos fornecidos no contexto
5. **Seguimento de instruções (`instruction_following`)** — Validação estrita de JSON e palavras proibidas
6. **Consistência (`consistency`)** — Aderência à identidade KASH e transparência sobre pesos-base
7. **Uso de ferramentas (`tool_use`)** — Chamada correta de ferramentas declaradas
8. **Velocidade (`latency_ms`)** — Latência média real por resposta

### Registro e promoção segura de versão
```bash
# Registrar avaliação de um experimento
python3 kash-model/experiments/version_manager.py record-eval \
  --run-id <RUN_ID> \
  --report kash-model/eval/reports/kash_v0_1_0.json

# Comparar duas versões registradas
python3 kash-model/experiments/version_manager.py compare \
  --run-a <RUN_A> --run-b <RUN_B>

# Promover versão apenas se passar no gate mínimo de qualidade
python3 kash-model/experiments/version_manager.py promote \
  --run-id <RUN_ID> \
  --version kash-model-v0.1.0
```

---

## 6. Exportação, Hospedagem Gratuita e Conexão com a KASH Platform

### Servir diretamente com adaptador LoRA (GPU ou sessão de teste)
```bash
python3 kash-model/training/serve_openai_compat.py \
  --adapter-dir kash-model/artifacts/kash-model-v0.1.0 \
  --model-version kash-model-v0.1.0 \
  --host 0.0.0.0 \
  --port 8000
```

### Mesclar adaptador e gerar quantização GGUF `Q4_K_M` (~2,5 GB)
```bash
python3 kash-model/training/export_model.py \
  --adapter-dir kash-model/artifacts/kash-model-v0.1.0 \
  --merged-dir kash-model/artifacts/kash-model-v0.1.0-merged \
  --print-gguf-commands
```

### Conectar na KASH Platform
1. Defina `KASH_MODEL_ENDPOINT` (ex.: URL pública HTTPS do túnel ou Space gratuito) e, opcionalmente, `KASH_MODEL_API_KEY` e `KASH_MODEL_VERSION` no ambiente do servidor Node.js.
2. Acione `POST /api/v1/kash-model/probe` ou abra o seletor de modelos na interface.
3. Estados suportados pela plataforma:
   - `online`: modelo selecionado como `Disponível` com streaming SSE ao vivo;
   - `hibernating` / `offline`: marcado honestamente como `Indisponível` no seletor e acionando failover automático no KASH Intelligence Engine.

---

## 7. Limitações Conhecidas da v0.1 e Plano de Evolução
- **Tamanho inicial de curadoria (60 exemplos base):** Excelente para validar infraestrutura, identidade e formato sem overfitting severo, mas requer expansão contínua (ex.: 500–2.000 exemplos curados ou filtrados via `--hf-augment`) para saltos amplos em código complexo.
- **Execução contínua a custo zero:** Provedores gratuitos hibernam por inatividade; por isso a arquitetura da KASH Platform trata a hibernação como comportamento esperado e nunca promete disponibilidade contínua garantida em cota gratuita.
- **Comparação com Gemini:** Nunca declare superioridade do `KASH Model` (`4B`) sobre modelos frontier (como Gemini) sem benchmarks independentes auditáveis que comprovem esse ganho no domínio medido.
