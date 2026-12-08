# 📊 Gestor de Escala CLT 5x2 — Grupo SBF

Sistema corporativo para planejamento, gestão e validação automatizada de escalas de trabalho no regime exclusivo **5x2 (CLT)** para redes de varejo (**Centauro**, **Nike Store**, **Fisia** e **Grupo SBF**).

---

## ⚡ Funcionalidades

- **Regime Exclusivo 5x2 (CLT)**: 5 dias trabalhados para 2 folgas semanais obrigatórias, trava estrita de 5 dias contínuos e rotação legal de domingos (máximo 2 domingos consecutivos).
- **Abertura Diária Obrigatória**: Balanceamento automático por loja e por time garantindo cobertura diária em todos os dias do ano, com fechamento exclusivo no **Natal (25/12)** e **Ano Novo (01/01)**.
- **Times Separados & Lideranças**: Suporte dedicado ao time de **Calçados** (e criação de novos times), com liderança e horários próprios, geração de escala independente e exportação separada.
- **Controle de Acesso & Isolamento por Filial**:
  - Cada loja possui login isolado (e-mail ou código da loja) vendo apenas os próprios dados.
  - Apenas o e-mail master do programador (`Sauro@gruposbf.com.br`) acessa todas as lojas, cria novas filiais e gerencia acessos/senhas.
- **Exportação Profissional**:
  - **CSV (Excel)**: UTF-8 com BOM, delimitador `;`, feriados fechados e cobertura diária.
  - **PDF / Impressão**: Layout oficial A4 Paisagem pronto para afixação em loja (Art. 74 § 2º CLT).

---

## 🚀 Como Subir no GitHub

No terminal dentro da pasta do projeto:

```bash
git remote add origin https://github.com/SEU_USUARIO/NOME_DO_REPOSITORIO.git
git push -u origin main
```

---

## 🔥 Como Publicar no Firebase App Hosting (via GitHub)

Este projeto já inclui o arquivo oficial [`apphosting.yaml`](./apphosting.yaml) pronto para o **Firebase App Hosting** (Next.js 14 com SSR e API Routes):

1. Acesse o [Firebase Console](https://console.firebase.google.com) e abra (ou crie) seu projeto.
2. No menu lateral, clique em **Build** → **App Hosting** → **Começar** (*Get started*).
3. Clique em **Conectar ao GitHub**, autorize sua conta e selecione o repositório deste projeto (`branch: main`).
4. Clique em **Finalizar e implantar** (*Finish and deploy*). O Firebase detectará automaticamente o Next.js + `apphosting.yaml`, rodará `npm run build` (`prisma generate && next build`) e publicará seu sistema com HTTPS automático!

### 🔒 Variáveis de Ambiente Recomendadas em Produção (Firebase App Hosting)
- `AUTH_SECRET`: chave secreta aleatória (≥ 32 caracteres) para assinar cookies de sessão.
- `DATABASE_URL` *(opcional, recomendado para persistência permanente em nuvem)*: string PostgreSQL/Supabase. Sem `DATABASE_URL`, o sistema inicia com os dados de `data/app_database.json` e grava alterações temporariamente em `/tmp`.
