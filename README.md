# 🎰 Mega-Sena Dashboard

Dashboard completo com estatísticas, probabilidades e sugestão de jogo — atualização automática em tempo real.

> A Mega-Sena é aleatória. Estatísticas históricas e sugestões não aumentam o retorno esperado de uma aposta.

Funciona de **dois modos**:

- **Ao vivo (local):** `node server.js` no seu PC — SSE em tempo real + polling a cada 5 min.
- **Estático (GitHub Pages):** site publicado no seu GitHub, sempre no ar. Um **robô (GitHub Actions)** busca os concursos novos sozinho e republica — sem precisar do seu PC ligado.

Usuários autenticados salvam apostas, jogos e histórico de sugestões de forma privada no Supabase. O modo visitante continua disponível e usa apenas o `localStorage` do navegador.

## ☁️ Publicar no GitHub Pages (acessar de qualquer lugar)

1. Crie um repositório no GitHub e envie este projeto (veja abaixo).
2. No GitHub, vá em **Settings → Pages → Build and deployment → Source** e escolha **GitHub Actions**.
3. Vá na aba **Actions**, abra o workflow *"Atualizar dados e publicar site"* e clique em **Run workflow** (a primeira publicação).
4. Pronto: o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

O robô roda automaticamente depois de cada sorteio (Ter/Qui/Sáb) e uma vez por dia, atualizando os dados e as estatísticas. As suas *Minhas Apostas* e *Meus Jogos* ficam salvos no seu navegador (localStorage).

O robô só confirma a atualização depois de consultar a Caixa e recuperar todos os concursos faltantes, incluindo lacunas no histórico. Falhas de rede, HTTP ou respostas inválidas têm novas tentativas e diagnóstico nos logs. Se a consulta continuar falhando, o processo termina com erro e o workflow não publica uma atualização falsa; a base anterior é preservada.

O cabeçalho separa a geração dos dados da última conferência oficial. “Conferido com a Caixa” significa que a base corresponde ao concurso confirmado naquela consulta, realizada há no máximo 26 horas (rotina diária mais margem). Depois disso mostra “Verificação antiga”; bases sem conferência mostram “Verificação pendente”. Uma falha de leitura ou de consulta no modo local mostra “Falha na atualização”, mantendo os resultados disponíveis. O status é reavaliado a cada minuto. A próxima data usa a informação oficial da Caixa quando disponível, incluindo concursos especiais.

### Enviar para o GitHub pela primeira vez

```bash
git init
git add .
git commit -m "Mega-Sena dashboard"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/NOME-DO-REPO.git
git push -u origin main
```

## 🚀 Como rodar

### Pré-requisitos
- [Node.js](https://nodejs.org/) v16 ou superior

### Instalação

```bash
# 1. Entre na pasta do projeto
cd megasena-dashboard

# 2. Instale as dependências
npm install

# 3. Inicie o servidor
node server.js
```

### Acesso

Abra no navegador: **http://localhost:3000**

---

## ✨ Funcionalidades

| Recurso | Descrição |
|---|---|
| 📡 **Auto-atualização** | Verifica novos resultados a cada 5 minutos via SSE |
| 🔔 **Notificações** | Alerta no browser quando sair novo resultado |
| 🎯 **Jogo sugerido** | Gerado com base em frequência + atraso + distribuição |
| 🔥 **Mapa de calor** | Visualização dos 60 números por frequência |
| 📊 **Gráficos** | Frequência, soma por sorteio, par/ímpar |
| 📋 **Histórico** | Últimos 50 resultados com scroll |
| 📐 **Padrões** | Soma, pares×ímpares e baixos×altos como descrições históricas |
| 🔐 **Conta privada** | Autenticação Supabase com isolamento por usuário (RLS) |
| 🧮 **Desdobramentos** | Fechamento completo de 7 a 15 dezenas, custo e garantias |
| 💰 **ROI** | Investimento, prêmios oficiais e resultado líquido |

---

## 🧠 Como o jogo é sugerido

`public/lottery.js` compartilha a geração e a avaliação entre o navegador e `stats.js`.

Cada estratégia prioriza dezenas usando frequência relativa à maior frequência da base e atraso relativo ao maior atraso atual. Os pesos de frequência/atraso são 50%/50% para Balanceada, 80%/20% para Quentes e 10%/90% para Frios. A seleção respeita seis inteiros distintos de 1 a 60, no máximo dois por faixa de dezena e de dois a quatro pares. Se duas estratégias coincidirem, uma dezena é substituída com a menor perda de prioridade possível, mantendo as restrições e gerando três jogos distintos de forma determinística.

O score de perfil vai de 0 a 100. Soma, paridade, distribuição por faixas, frequência, atraso e sequências recebem pesos 0,20/0,15/0,15/0,15/0,15/0,10, divididos pela soma 0,90. A faixa de soma 150–210 é apenas um critério descritivo; não é uma condição de validade nem torna uma combinação mais provável. A análise de jogos usa exatamente a mesma fórmula. Uma combinação já sorteada não recebe penalidade.

**Esse score não é porcentagem nem previsão.** Cada combinação específica de seis dezenas tem chance de sena de 1 em 50.063.860 em um sorteio justo. Frequências observadas e atrasos descrevem o passado.

O histórico salva IDs estáveis das estratégias. Para registros antigos, identifica os nomes, recalcula acertos pelas dezenas salvas e calcula cada média com seu próprio número de amostras válidas, preservando os jogos originais. Sugestões de um concurso já registradas não são sobrescritas.

---

## 📡 Endpoints da API

| Rota | Descrição |
|---|---|
| `GET /api/data` | Todos os resultados + estatísticas |
| `GET /api/stats` | Apenas estatísticas calculadas |
| `GET /api/stream` | SSE — stream de eventos em tempo real |

---

## 🛠️ Scripts

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o servidor local (modo ao vivo) |
| `npm run fetch` | Baixa todo o histórico para `data.json` |
| `npm run enrich` | Rebaixa tudo p/ preencher jackpot, cidades e premiações |
| `npm run update` | Busca apenas os concursos novos (usado pelo robô) |
| `npm run build` | Gera `public/data.json` e `public/stats.json` (site estático) |
| `npm test` | Executa os testes automatizados |
| `npm run check` | Valida os scripts e executa os testes |

## 🔐 Configuração segura do Supabase

1. Copie `.env.example` apenas como referência e configure as variáveis no ambiente; não versione `.env`.
2. Use `SUPABASE_DB_URL` com `node setup-supabase.js` para aplicar a migração de tabelas e RLS.
3. Use `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` somente para `node populate-supabase.js`.
4. A chave `service_role` nunca deve aparecer no frontend, em commits ou em logs.

O frontend contém somente a chave pública `anon`, protegida pelas políticas RLS em `supabase/migrations/`.

Arquitetura dos dados: `caixa.js` (normalização + gravação atômica) e `stats.js` (cálculo das estatísticas) são compartilhados por `server.js`, `build.js` e `update.js` — uma única fonte da verdade.

### Consulta bloqueada pela Caixa (HTTP 403)

O robô tenta primeiro a Caixa. Em caso de indisponibilidade, consulta a [API Loterias de guto-alves](https://github.com/guto-alves/loterias-api), um serviço independente gratuito. Não usa proxy nem muda as proteções da Caixa. Respostas 403/404 não são repetidas na mesma fonte.

O fallback valida modalidade, concurso, data, seis dezenas únicas, rateios e valores antes de salvar. Recusa concursos anteriores à base ou divergentes dos já salvos. Resultados oficiais existentes são preservados. Se as duas fontes falharem, o arquivo canônico permanece intacto.

`dataSource` identifica a origem da conferência mais recente (`caixa` ou `loterias-api`); novos resultados também levam `source`. `lastCheckedAt` registra essa consulta, não necessariamente uma confirmação direta da Caixa. O dashboard mostra **Conferido em fonte alternativa**, com indicador amarelo, quando a fonte direta estiver indisponível. A API alternativa pode atrasar ou ficar fora do ar e não oferece garantia de disponibilidade.

## ⚠️ Aviso

A Mega-Sena é **100% aleatória**. A análise estatística mostra padrões históricos, mas não prevê resultados futuros. Jogue com responsabilidade.

---

## 🔧 Personalização

Para alterar o intervalo de polling, edite em `server.js`:

```js
const POLL_INTERVAL = 5 * 60 * 1000; // 5 minutos (em ms)
```
