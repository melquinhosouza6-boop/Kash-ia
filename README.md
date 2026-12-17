# KASH IA — KASH Platform & KASH Model

Plataforma própria de inteligência artificial (**KASH Platform**) integrada ao modelo próprio adaptado via QLoRA (**KASH Model**), projetada para operar com **orçamento inicial de R$ 0**, infraestrutura modular independente de provedor único e evolução contínua baseada em avaliação mensurável.

> **Transparência Técnica:** O `KASH Model` (`kash-model-v0.1.0`) não afirma ser pré-treinado do zero. Ele realiza **fine-tuning supervisionado (QLoRA 4-bit NF4)** sobre os pesos abertos de **`Qwen/Qwen3-4B`** (`Apache-2.0`), e só é marcado como `Disponível` na interface quando um servidor real responde às verificações de saúde.

---

## 1. Arquitetura dos Dois Produtos Integrados

### 1.1 KASH Platform (`/src`, `/server.ts`)
- **Frontend:** React 19 + TypeScript + Tailwind CSS (design responsivo desktop/mobile-first, seletor de modelos por categoria, streaming SSE, visualização de artefatos e gerenciamento de memória/arquivos).
- **Backend:** Node.js + Express (`server.ts`) com persistência em PostgreSQL via Drizzle ORM (`src/db/schema.ts`), autenticação JWT/Firebase, auditoria e isolamento de sandbox.
- **API Centralizada (`v1`):** Endpoints autenticados em `/api/v1/*` (`src/routes/kashPlatformApi.ts`):
  - `GET /api/v1/health` — Saúde pública da API
  - `GET /api/v1/platform/overview` — Manifesto da plataforma, ferramentas, provedores e status do KASH Model
  - `GET /api/v1/providers/health` — Diagnóstico em tempo real dos provedores configurados
  - `GET /api/v1/kash-model` e `POST /api/v1/kash-model/probe` — Estado e sonda ao vivo do endpoint do KASH Model (`not_configured`, `online`, `hibernating`, `offline`, `auth_error`)
  - `POST /api/v1/intelligence/plan` — Plano estruturado gerado pelo KASH Intelligence Engine
  - `GET /api/v1/models` — Catálogo multimodelo com disponibilidade real
  - `GET/POST /api/v1/conversations` e `GET /api/v1/conversations/:id/messages` — Conversas e histórico persistente
  - `GET/POST/DELETE /api/v1/memories` — Memórias persistentes de longo prazo
  - `GET/POST/DELETE /api/v1/files` — Arquivos de workspace
  - `GET /api/v1/tools` e `POST /api/v1/tools/execute` — Catálogo e execução direta de ferramentas (`smart_calculator`, `execute_code_sandbox`, `web_search`, `read_webpage`, `generate_document`)
- **KASH Intelligence Engine (`src/lib/kashIntelligenceEngine.ts`):** Analisa intenção, escolhe modo cognitivo, recupera memórias relevantes, planeja etapas, seleciona ferramentas e coordena o roteamento multimodelo com failover seguro.
- **Sistema Multimodelo (`src/lib/aiProviders.ts`, `src/lib/kashModelClient.ts`):** Suporta **KASH Model** (OpenAI-compatible SSE), **Gemini** e provedores externos configurados via variáveis de ambiente, exibindo status real de disponibilidade.

### 1.2 KASH Model (`/kash-model`)
Pipeline reproduzível em Python/PyTorch para preparar datasets sem vazamento, treinar via QLoRA em GPUs gratuitas (Google Colab T4 / Kaggle T4-P100), avaliar antes/depois em 8 dimensões, versionar releases e servir via HTTP/SSE compatível com a KASH Platform. Veja detalhes completos em [`kash-model/README.md`](kash-model/README.md).

---

## 2. Como Executar a KASH Platform Localmente

### Pré-requisitos
- Node.js `>= 20`
- Banco PostgreSQL (`DATABASE_URL`)
- Python `>= 3.11` (para sandbox Python e scripts de preparação/avaliação do `kash-model`)

### Passos
1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env` e configure **apenas chaves gratuitas que desejar habilitar**:
   - Obrigatório para banco e auth: `DATABASE_URL`, `SESSION_SECRET`
   - Provedores de IA gratuitos opcionais: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `COHERE_API_KEY`
   - Integração com o KASH Model (após treinar e hospedar):
     ```env
     KASH_MODEL_ENDPOINT="https://sua-url-gratuita.trycloudflare.com"
     KASH_MODEL_API_KEY="seu-token-opcional"
     KASH_MODEL_VERSION="kash-model-v0.1.0"
     ```
3. Aplique o schema no banco PostgreSQL (se banco novo):
   ```bash
   npx drizzle-kit push
   ```
4. Inicie em modo desenvolvimento (porta `3000`):
   ```bash
   npm run dev
   ```
5. Para build e execução de produção:
   ```bash
   npm run lint
   npm run build
   npm start
   ```

---

## 3. Ciclo Completo de Treinamento e Conexão do KASH Model (R$ 0)

Como servidores web gratuitos (ou containers CPU-only) não executam fine-tuning de modelos 4B localmente, o fluxo gratuito é dividido em duas etapas:

1. **Preparar e validar datasets localmente (CPU):**
   ```bash
   python3 kash-model/scripts/check_env.py --check-hf
   python3 kash-model/datasets/prepare_datasets.py
   python3 kash-model/datasets/validate_dataset.py
   ```
2. **Treinar na GPU gratuita (Google Colab T4 ou Kaggle T4/P100):**
   - Abra `kash-model/notebooks/kash_model_colab_t4.ipynb` (Google Colab) ou `kash-model/notebooks/kash_model_kaggle_t4.ipynb` (Kaggle).
   - O treinamento usa `QLoRA 4-bit`, gradient checkpointing, `paged_adamw_8bit` e retomada automática por checkpoints (`--resume-from-checkpoint auto`), sem scripts artificiais de anti-hibernação.
   - O próprio notebook executa avaliação baseline (`Qwen/Qwen3-4B`) e pós-treino (`KASH Model`) com `evaluate_kash_model.py` e registra o resultado em `kash-model/experiments/registry.json` via `version_manager.py`.
3. **Servir gratuitamente e conectar na KASH Platform:**
   - Exporte os adaptadores ou mescle/quantize para GGUF `Q4_K_M` (`export_model.py --print-gguf-commands`) para rodar com baixo custo em CPU/GPU gratuita (ex.: Hugging Face Spaces gratuito, máquina local com túnel seguro ou Colab durante sessão de teste).
   - Ou suba diretamente o servidor compatível:
     ```bash
     python3 kash-model/training/serve_openai_compat.py \
       --adapter-dir kash-model/artifacts/kash-model-v0.1.0 \
       --model-version kash-model-v0.1.0 \
       --host 0.0.0.0 --port 8000
     ```
   - Configure `KASH_MODEL_ENDPOINT` na KASH Platform e teste via `POST /api/v1/kash-model/probe`. Se o host gratuito hibernar ou cair, a plataforma detecta `hibernating`/`offline` automaticamente e faz fallback seguro para o próximo provedor disponível configurado.

---

## 4. Como Atualizar, Testar e Evoluir o Sistema

### Verificação técnica após alterações na Plataforma
```bash
npm run lint
npm run build
```

### Evolução Contínua do KASH Model (`v0.1` → `v0.2` → `v0.3`)
1. **Expandir curadoria:** Adicione novos exemplos de alta qualidade em `kash-model/datasets/raw/*.jsonl` (conversação, raciocínio, programação, instruções e identidade KASH).
2. **Garantir ausência de vazamento (data leakage):** Sempre rode `prepare_datasets.py` + `validate_dataset.py` para confirmar `vazamentos=0` contra `eval_benchmark.jsonl`.
3. **Comparar antes e depois:** Nunca promova um adaptador sem rodar `evaluate_kash_model.py` com `--baseline-report` e aprovar o gate do `version_manager.py`.
4. **Atualizar versão ativa:** Use `version_manager.py promote --run-id <id> --version <nova-versao>` para atualizar `configs/active_release.json` e `experiments/registry.json`.

---

## 5. Regras Obrigatórias de Orçamento e Segurança
- **Orçamento R$ 0:** Não ativar planos pagos, billing automático ou endpoints pagos sem autorização explícita.
- **Credenciais seguras:** Nunca exponha `GEMINI_API_KEY`, `DATABASE_URL`, `SESSION_SECRET` ou `KASH_MODEL_API_KEY` no frontend ou repositório Git.
- **Integridade de estado:** Ferramentas e modelos só aparecem como `Disponível` quando possuem integração e conectividade reais; nunca simule respostas de IA ou declare superioridade sem avaliação independente.
